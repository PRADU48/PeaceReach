import { withApiErrorHandling } from "@/lib/error-core";
import { NextResponse } from "next/server";
import { z } from "zod";
import { handleDeliveryWebhook } from "@/lib/deliverability";

const webhookSchema = z.object({
  event: z.enum(["bounce", "complaint", "delivered"]),
  email: z.string().email(),
  userId: z.string().min(2).optional(),
  providerId: z.string().optional(),
  bounceType: z.enum(["hard", "soft"]).optional(),
  reason: z.string().optional()
});

import { timingSafeStringEqual } from "@/lib/security";

function verifyWebhookSecret(request: Request) {
  const secret = process.env.DELIVERABILITY_WEBHOOK_SECRET || process.env.CRON_SECRET;
  if (!secret) {
    return process.env.NODE_ENV !== "production";
  }

  const auth = request.headers.get("authorization");
  const hasToken = auth ? auth.toLowerCase().startsWith("bearer ") : false;
  const token = hasToken ? auth!.substring(7) : "";
  return hasToken && timingSafeStringEqual(token, secret);
}

const POSTHandler = async function POST(request: Request) {
  if (!verifyWebhookSecret(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = webhookSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid webhook payload", details: parsed.error.flatten() }, { status: 400 });
  }

  const result = await handleDeliveryWebhook(parsed.data);

  if (!result.ok) {
    return NextResponse.json(result, { status: 422 });
  }

  return NextResponse.json(result);
}

export const POST = withApiErrorHandling(POSTHandler);
