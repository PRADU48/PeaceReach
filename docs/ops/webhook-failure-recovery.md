# Webhook Failure Recovery

## When to Use
Use when Razorpay or deliverability webhooks fail, are delayed, or show signature/retry errors.

## Who Can Perform It
Owner, billing admin, or operations admin.

## Required Access
Razorpay dashboard, webhook delivery logs, PaceReach admin, Supabase read access.

## Steps
1. Confirm webhook URL points to production.
2. Confirm live webhook secret is configured and current.
3. Review failed webhook attempts in Razorpay and app logs.
4. Replay eligible webhook events from Razorpay.
5. Run billing reconciliation after replay.
6. Review `app_error_events` for webhook route errors and request IDs.

## Safety Warnings
- Never paste webhook secrets into logs or support tickets.
- Do not trust unsigned webhook payloads.
- Do not manually grant access before matching the payment event to a provider record.

## Verification
- Replayed webhook returns a 2xx response.
- Billing projections match Razorpay live state.
- No repeated webhook failures remain for the same event.

## Rollback or Manual Recovery
- If replay cannot be completed, reconcile manually from Razorpay dashboard evidence.
- Add a manual admin audit note for any entitlement correction.
- Keep checkout disabled if webhook delivery remains unreliable.
