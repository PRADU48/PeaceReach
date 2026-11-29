import { logger } from "@/lib/logger";

export type EmailWebhookResult =
  | { ok: true; duplicate?: boolean; event?: string }
  | { ok: false; status: number; error: string };

export interface DbClientLike {
  query(sql: string, params?: unknown[]): Promise<{ rows: any[]; rowCount?: number | null }>;
}

/**
 * Cancel all future pending follow-up steps for a recipient in a campaign.
 */
async function cancelFutureFollowUps(client: DbClientLike, campaignId: string, recipientId: string) {
  const result = await client.query(
    `
    UPDATE "EmailJob"
    SET status = 'CANCELED',
        error = 'Cancelled: Recipient replied, bounced, or unsubscribed',
        "updatedAt" = now()
    WHERE "campaignId" = $1
      AND "recipientId" = $2
      AND status = 'PENDING'
    RETURNING id
    `,
    [campaignId, recipientId]
  );

  logger.info("webhooks.cancelled_future_steps", {
    campaignId,
    recipientId,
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

  const logQuery = await client.query(
    'SELECT id, "campaignId", "recipientId", "userId", "toEmail" FROM "EmailLog" WHERE "providerId" = $1 LIMIT 1',
    [providerMessageId]
  );

  if (!logQuery.rows || logQuery.rows.length === 0) {
    logger.warn("webhooks.job_not_found_for_message", { providerMessageId });
    return { ok: false, status: 404, error: "Associated email log not found" };
  }

  const {
    id: logId,
    campaignId,
    recipientId,
    userId,
    toEmail
  } = logQuery.rows[0] as {
    id: string;
    campaignId: string;
    recipientId: string | null;
    userId: string;
    toEmail: string;
  };
  const targetEmail = (recipientEmail || toEmail || "").trim().toLowerCase();

  let mappedEvent: "sent" | "failed" | "bounced" | "opened" | "clicked" | "replied" | "unsubscribed" = "sent";
  const normalizedType = eventType.toLowerCase();
  if (normalizedType.includes("bounce")) mappedEvent = "bounced";
  else if (normalizedType.includes("complain") || normalizedType.includes("spam")) mappedEvent = "bounced";
  else if (normalizedType.includes("open")) mappedEvent = "opened";
  else if (normalizedType.includes("click")) mappedEvent = "clicked";
  else if (normalizedType.includes("reply")) mappedEvent = "replied";
  else if (normalizedType.includes("unsubscribe")) mappedEvent = "unsubscribed";

  const webhookEventKey = `email.webhook:${providerEventId}`;

  await client.query("BEGIN");
  try {
    // Serialize concurrent deliveries of the same providerEventId across workers/instances.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`email-webhook:${providerEventId}`]);

    const existing = await client.query(
      'SELECT id FROM "SystemEvent" WHERE "eventType" = $1 LIMIT 1',
      [webhookEventKey]
    );
    if (existing.rows && existing.rows.length > 0) {
      await client.query("COMMIT");
      return { ok: true, duplicate: true, event: mappedEvent };
    }

    await client.query(
      `
      INSERT INTO "SystemEvent" (id, "eventType", "userId", metadata, "createdAt")
      VALUES (gen_random_uuid(), $1, $2, $3, now())
      `,
      [
        webhookEventKey,
        userId,
        JSON.stringify({
          logId,
          campaignId,
          recipientId,
          mappedEvent,
          providerMessageId,
          providerEventId,
          rawType: eventType
        })
      ]
    );

    if (mappedEvent === "bounced") {
      if (recipientId) {
        await client.query('UPDATE "Recipient" SET status = \'BOUNCED\' WHERE id = $1', [recipientId]);
      }
      await client.query(
        'UPDATE "EmailLog" SET "deliveryStatus" = \'bounced\', "bounceType" = \'hard\', "deliveryReason" = $2, "updatedAt" = now() WHERE id = $1',
        [logId, eventType]
      );

      if (targetEmail) {
        await client.query(
          `
          INSERT INTO "SuppressionEntry" (id, "userId", email, reason, source, "campaignId", "createdAt")
          VALUES (gen_random_uuid(), $1, $2, 'hard_bounce', 'webhook', $3, now())
          ON CONFLICT ("userId", email) DO NOTHING
          `,
          [userId, targetEmail, campaignId]
        );
      }

      if (recipientId) {
        await cancelFutureFollowUps(client, campaignId, recipientId);
      }
    } else if (mappedEvent === "unsubscribed") {
      if (recipientId) {
        await client.query('UPDATE "Recipient" SET status = \'UNSUBSCRIBED\' WHERE id = $1', [recipientId]);
      }

      if (targetEmail) {
        await client.query(
          `
          INSERT INTO "SuppressionEntry" (id, "userId", email, reason, source, "campaignId", "createdAt")
          VALUES (gen_random_uuid(), $1, $2, 'unsubscribe', 'webhook', $3, now())
          ON CONFLICT ("userId", email) DO NOTHING
          `,
          [userId, targetEmail, campaignId]
        );
      }

      if (recipientId) {
        await cancelFutureFollowUps(client, campaignId, recipientId);
      }
    } else if (mappedEvent === "replied") {
      if (recipientId) {
        await client.query('UPDATE "Recipient" SET status = \'REPLIED\' WHERE id = $1', [recipientId]);
        await cancelFutureFollowUps(client, campaignId, recipientId);
      }
    }

    await client.query("COMMIT");
    logger.info("webhooks.processed_successfully", { logId, event: mappedEvent, providerEventId });
    return { ok: true, duplicate: false, event: mappedEvent };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  }
}
