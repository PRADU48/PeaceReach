import { logger } from "@/lib/logger";

export type EmailWebhookResult =
  | { ok: true; duplicate?: boolean; event?: string }
  | { ok: false; status: number; error: string };

export interface DbClientLike {
  query(sql: string, params?: unknown[]): Promise<{ rows: any[]; rowCount?: number | null }>;
}

/**
 * Cancel all future pending/scheduled follow-up steps for a contact in a campaign.
 */
async function cancelFutureFollowUps(client: DbClientLike, campaignId: string, contactId: string) {
  const result = await client.query(
    `
    UPDATE email_jobs
    SET status = 'cancelled',
        error_message = 'Cancelled: Recipient replied, bounced, or unsubscribed',
        updated_at = now()
    WHERE campaign_id = $1
      AND contact_id = $2
      AND status IN ('pending', 'scheduled')
    RETURNING id
    `,
    [campaignId, contactId]
  );

  logger.info("webhooks.cancelled_future_steps", {
    campaignId,
    contactId,
    cancelledCount: result.rows?.length ?? 0
  });
}

export function extractEmailWebhookFields(body: any) {
  const eventType = String(body?.type || body?.event || "").trim();
  const providerEventId = String(
    body?.id || body?.event_id || body?.providerEventId || body?.data?.event_id || ""
  ).trim();
  const providerMessageId = String(
    body?.data?.email_id || body?.data?.message_id || body?.providerMessageId || body?.messageId || ""
  ).trim();
  const recipientEmail = String(
    body?.data?.to?.[0] || body?.email || body?.recipient || ""
  ).trim();

  return { eventType, providerEventId, providerMessageId, recipientEmail };
}

export async function processEmailWebhookPayload(
  client: DbClientLike,
  body: any
): Promise<EmailWebhookResult> {
  const { eventType, providerEventId, providerMessageId, recipientEmail } = extractEmailWebhookFields(body);

  if (!eventType || !providerMessageId || !providerEventId) {
    logger.warn("webhooks.missing_essential_data", {
      hasEventType: Boolean(eventType),
      hasProviderEventId: Boolean(providerEventId),
      hasProviderMessageId: Boolean(providerMessageId)
    });
    return { ok: false, status: 400, error: "Missing event type, provider event ID, or provider message ID" };
  }

  const jobQuery = await client.query(
    "SELECT id, campaign_id, contact_id, workspace_id FROM email_jobs WHERE provider_message_id = $1 LIMIT 1",
    [providerMessageId]
  );

  if (!jobQuery.rows || jobQuery.rows.length === 0) {
    logger.warn("webhooks.job_not_found_for_message", { providerMessageId });
    return { ok: false, status: 404, error: "Associated email job not found" };
  }

  const { id: jobId, campaign_id: campaignId, contact_id: contactId, workspace_id: workspaceId } = jobQuery.rows[0];

  let mappedEvent: "sent" | "failed" | "bounced" | "opened" | "clicked" | "replied" | "unsubscribed" = "sent";
  const normalizedType = eventType.toLowerCase();
  if (normalizedType.includes("bounce")) mappedEvent = "bounced";
  else if (normalizedType.includes("complain") || normalizedType.includes("spam")) mappedEvent = "bounced";
  else if (normalizedType.includes("open")) mappedEvent = "opened";
  else if (normalizedType.includes("click")) mappedEvent = "clicked";
  else if (normalizedType.includes("reply")) mappedEvent = "replied";
  else if (normalizedType.includes("unsubscribe")) mappedEvent = "unsubscribed";

  await client.query("BEGIN");
  try {
    // Serialize concurrent deliveries of the same providerEventId across workers/instances.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`email-webhook:${providerEventId}`]);

    const existing = await client.query(
      "SELECT id FROM email_events WHERE provider_event_id = $1 LIMIT 1",
      [providerEventId]
    );
    if (existing.rows && existing.rows.length > 0) {
      await client.query("COMMIT");
      return { ok: true, duplicate: true, event: mappedEvent };
    }

    const inserted = await client.query(
      `
      INSERT INTO email_events (id, job_id, campaign_id, contact_id, event_type, provider_message_id, provider_event_id, metadata, created_at)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, now())
      ON CONFLICT (provider_event_id) WHERE provider_event_id IS NOT NULL DO NOTHING
      RETURNING id
      `,
      [jobId, campaignId, contactId, mappedEvent, providerMessageId, providerEventId, JSON.stringify(body)]
    );

    if (!inserted.rows || inserted.rows.length === 0) {
      await client.query("COMMIT");
      return { ok: true, duplicate: true, event: mappedEvent };
    }

    if (mappedEvent === "bounced") {
      await client.query("UPDATE contacts SET status = 'bounced', updated_at = now() WHERE id = $1", [contactId]);
      await client.query(
        "UPDATE email_jobs SET status = 'bounced', error_message = 'Bounced: Recipient rejected by provider', updated_at = now() WHERE id = $1",
        [jobId]
      );

      if (recipientEmail) {
        await client.query(
          `
          INSERT INTO suppression_list (id, workspace_id, email, reason, created_at)
          VALUES (gen_random_uuid(), $1, $2, 'bounce', now())
          ON CONFLICT (workspace_id, email) DO NOTHING
          `,
          [workspaceId, recipientEmail.toLowerCase()]
        );
      }

      await cancelFutureFollowUps(client, campaignId, contactId);
    } else if (mappedEvent === "unsubscribed") {
      await client.query("UPDATE contacts SET status = 'unsubscribed', updated_at = now() WHERE id = $1", [contactId]);

      if (recipientEmail) {
        await client.query(
          `
          INSERT INTO unsubscribes (id, workspace_id, campaign_id, email, created_at)
          VALUES (gen_random_uuid(), $1, $2, $3, now())
          ON CONFLICT (workspace_id, email) DO NOTHING
          `,
          [workspaceId, campaignId, recipientEmail.toLowerCase()]
        );

        await client.query(
          `
          INSERT INTO suppression_list (id, workspace_id, email, reason, created_at)
          VALUES (gen_random_uuid(), $1, $2, 'unsubscribe', now())
          ON CONFLICT (workspace_id, email) DO NOTHING
          `,
          [workspaceId, recipientEmail.toLowerCase()]
        );
      }

      await cancelFutureFollowUps(client, campaignId, contactId);
    } else if (mappedEvent === "replied") {
      await client.query("UPDATE contacts SET status = 'replied', updated_at = now() WHERE id = $1", [contactId]);
      await cancelFutureFollowUps(client, campaignId, contactId);
    }

    await client.query("COMMIT");
    logger.info("webhooks.processed_successfully", { jobId, event: mappedEvent, providerEventId });
    return { ok: true, duplicate: false, event: mappedEvent };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  }
}
