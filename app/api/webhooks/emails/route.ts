import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { logger } from "@/lib/logger";
import { timingSafeStringEqual } from "@/lib/security";


export const dynamic = "force-dynamic";

/**
 * Helper to cancel all future pending/scheduled follow-up steps for a contact in a campaign.
 */
async function cancelFutureFollowUps(client: any, campaignId: string, contactId: string) {
  // Find all future jobs that are scheduled or pending
  const futureJobsQuery = await client.query(
    `
    SELECT id FROM email_jobs
    WHERE campaign_id = $1
      AND contact_id = $2
      AND status IN ('pending', 'scheduled')
    `,
    [campaignId, contactId]
  );

  const jobsToCancel = futureJobsQuery.rows;

  // Mark them as cancelled in DB
  await client.query(
    `
    UPDATE email_jobs
    SET status = 'cancelled',
        error_message = 'Cancelled: Recipient replied, bounced, or unsubscribed',
        updated_at = now()
    WHERE campaign_id = $1
      AND contact_id = $2
      AND status IN ('pending', 'scheduled')
    `,
    [campaignId, contactId]
  );



  logger.info("webhooks.cancelled_future_steps", { campaignId, contactId, cancelledCount: jobsToCancel.length });
}

export async function POST(req: Request) {
  // 1. Verify webhook access secret (header only)
  const expectedSecret = process.env.DELIVERABILITY_WEBHOOK_SECRET;
  const authHeader = req.headers.get("authorization");
  const hasToken = authHeader ? authHeader.toLowerCase().startsWith("bearer ") : false;
  const token = hasToken ? authHeader!.substring(7) : "";
  if (!expectedSecret || !hasToken || !timingSafeStringEqual(token, expectedSecret)) {
    logger.warn("webhooks.unauthorized_access_attempt");
    return NextResponse.json({ error: "Unauthorized: Invalid Webhook Secret Token" }, { status: 401 });
  }

  const client = await pool.connect();

  try {
    const body = await req.json();
    logger.info("webhooks.incoming_payload", {
      type: body?.type ?? body?.event ?? null,
      hasMessageId: Boolean(body?.data?.email_id || body?.data?.message_id || body?.providerMessageId || body?.messageId),
      hasRecipient: Boolean(body?.data?.to?.[0] || body?.email || body?.recipient)
    });

    // Handle standard Resend or custom formatted payload
    // Resend type: email.sent, email.bounced, email.opened, email.clicked, email.complained
    const eventType = body.type || body.event;
    const providerMessageId = body.data?.email_id || body.data?.message_id || body.providerMessageId || body.messageId;
    const recipientEmail = body.data?.to?.[0] || body.email || body.recipient;
    
    if (!eventType || !providerMessageId) {
      logger.warn("webhooks.missing_essential_data", { eventType, providerMessageId });
      return NextResponse.json({ error: "Missing event type or provider message ID" }, { status: 400 });
    }

    // 2. Fetch the corresponding email job using providerMessageId
    const jobQuery = await client.query(
      "SELECT id, campaign_id, contact_id, workspace_id FROM email_jobs WHERE provider_message_id = $1 LIMIT 1",
      [providerMessageId]
    );

    if (jobQuery.rowCount === 0) {
      logger.warn("webhooks.job_not_found_for_message", { providerMessageId });
      return NextResponse.json({ error: "Associated email job not found" }, { status: 404 });
    }

    const { id: jobId, campaign_id: campaignId, contact_id: contactId, workspace_id: workspaceId } = jobQuery.rows[0];

    await client.query("BEGIN");

    // Map provider event type to our standard list
    let mappedEvent: "sent" | "failed" | "bounced" | "opened" | "clicked" | "replied" | "unsubscribed" = "sent";
    
    if (eventType.includes("bounce")) mappedEvent = "bounced";
    else if (eventType.includes("complain") || eventType.includes("spam")) mappedEvent = "bounced"; // treated as bounce / spam
    else if (eventType.includes("open")) mappedEvent = "opened";
    else if (eventType.includes("click")) mappedEvent = "clicked";
    else if (eventType.includes("reply")) mappedEvent = "replied";
    else if (eventType.includes("unsubscribe")) mappedEvent = "unsubscribed";

    // 3. Save to email_events
    await client.query(
      `
      INSERT INTO email_events (id, job_id, campaign_id, contact_id, event_type, provider_message_id, metadata, created_at)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, now())
      `,
      [jobId, campaignId, contactId, mappedEvent, providerMessageId, JSON.stringify(body)]
    );

    // 4. Update state depending on event type
    if (mappedEvent === "bounced") {
      // Mark contact as bounced
      await client.query("UPDATE contacts SET status = 'bounced', updated_at = now() WHERE id = $1", [contactId]);
      
      // Update the failed job status
      await client.query("UPDATE email_jobs SET status = 'bounced', error_message = 'Bounced: Recipient rejected by provider', updated_at = now() WHERE id = $1", [jobId]);

      // Add to workspace global suppression list
      if (recipientEmail) {
        await client.query(
          `
          INSERT INTO suppression_list (id, workspace_id, email, reason, created_at)
          VALUES (gen_random_uuid(), $1, $2, 'bounce', now())
          ON CONFLICT (workspace_id, email) DO NOTHING
          `,
          [workspaceId, recipientEmail]
        );
      }

      // Stop future sequence follow-ups
      await cancelFutureFollowUps(client, campaignId, contactId);
    } 
    else if (mappedEvent === "unsubscribed") {
      // Mark contact as unsubscribed
      await client.query("UPDATE contacts SET status = 'unsubscribed', updated_at = now() WHERE id = $1", [contactId]);

      // Add to unsubscribes
      if (recipientEmail) {
        await client.query(
          `
          INSERT INTO unsubscribes (id, workspace_id, campaign_id, email, created_at)
          VALUES (gen_random_uuid(), $1, $2, $3, now())
          ON CONFLICT (workspace_id, email) DO NOTHING
          `,
          [workspaceId, campaignId, recipientEmail]
        );

        // Also suppress globally in workspace
        await client.query(
          `
          INSERT INTO suppression_list (id, workspace_id, email, reason, created_at)
          VALUES (gen_random_uuid(), $1, $2, 'unsubscribe', now())
          ON CONFLICT (workspace_id, email) DO NOTHING
          `,
          [workspaceId, recipientEmail]
        );
      }

      // Stop future sequence follow-ups
      await cancelFutureFollowUps(client, campaignId, contactId);
    } 
    else if (mappedEvent === "replied") {
      // Mark contact as replied
      await client.query("UPDATE contacts SET status = 'replied', updated_at = now() WHERE id = $1", [contactId]);

      // Stop future sequence follow-ups (reply stop constraint)
      await cancelFutureFollowUps(client, campaignId, contactId);
    }

    await client.query("COMMIT");
    logger.info("webhooks.processed_successfully", { jobId, event: mappedEvent });
    
    return NextResponse.json({ success: true });
  } catch (err: any) {
    await client.query("ROLLBACK");
    logger.error("webhooks.processing_failed", { error: err.message || String(err) });
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  } finally {
    client.release();
  }
}
