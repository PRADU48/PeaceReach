import { withApiErrorHandling } from "@/lib/error-core";
import { NextResponse } from "next/server";
import { z } from "zod";
import { processUnsubscribeByToken } from "@/lib/deliverability";

const querySchema = z.object({
  token: z.string().min(8)
});

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function unsubscribeHtml(message: string, success: boolean) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Unsubscribe — PaceReach</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 480px; margin: 48px auto; padding: 0 20px; color: #EAEAEA; }
    .card { border: 1px solid #3E4A3F; border-radius: 12px; padding: 24px; }
    .muted { color: #A1A1AA; font-size: 14px; margin-top: 12px; }
    .success { color: #3E4A3F; }
    .error { color: #6B1A28; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Unsubscribe</h1>
    <p class="${success ? "success" : "error"}">${message}</p>
    <p class="muted">PaceReach helps senders honor opt-out requests. This does not affect emails from other services.</p>
  </div>
</body>
</html>`;
}

const GETHandler = async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = querySchema.safeParse({ token: url.searchParams.get("token") });

  if (!parsed.success) {
    return new NextResponse(unsubscribeHtml("This unsubscribe link is invalid.", false), {
      status: 400,
      headers: { "Content-Type": "text/html; charset=utf-8" }
    });
  }

  const result = await processUnsubscribeByToken(parsed.data.token);

  if (!result.ok) {
    return new NextResponse(
      unsubscribeHtml("This unsubscribe link has expired or was already used.", false),
      { status: 410, headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  }

  return new NextResponse(
    unsubscribeHtml(`You have been unsubscribed (${escapeHtml(result.email)}). You will not receive further emails from this sender via PaceReach.`, true),
    { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}

const POSTHandler = async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = querySchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid token" }, { status: 400 });
  }

  const result = await processUnsubscribeByToken(parsed.data.token);

  if (!result.ok) {
    return NextResponse.json({ error: "Invalid or expired token" }, { status: 410 });
  }

  return NextResponse.json({ ok: true, email: result.email });
}

export const GET = withApiErrorHandling(GETHandler);
export const POST = withApiErrorHandling(POSTHandler);
