import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { logger } from "@/lib/logger";
import { timingSafeStringEqual } from "@/lib/security";
import { processEmailWebhookPayload } from "@/lib/email-webhook";

export const dynamic = "force-dynamic";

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
      hasEventId: Boolean(body?.id || body?.event_id || body?.providerEventId || body?.data?.event_id),
      hasMessageId: Boolean(body?.data?.email_id || body?.data?.message_id || body?.providerMessageId || body?.messageId),
      hasRecipient: Boolean(body?.data?.to?.[0] || body?.email || body?.recipient)
    });

    const result = await processEmailWebhookPayload(client, body);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({ success: true, duplicate: Boolean(result.duplicate) });
  } catch (err: any) {
    logger.error("webhooks.processing_failed", { error: err?.message || String(err) });
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  } finally {
    client.release();
  }
}
