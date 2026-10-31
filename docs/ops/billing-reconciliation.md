# Billing Reconciliation

## When to Use
Use daily during paid beta and after webhook outages, refund requests, plan changes, or Razorpay incidents.

## Who Can Perform It
Owner or billing admin.

## Required Access
PaceReach admin billing pages, Razorpay dashboard, Supabase read access.

## Steps
1. Review Razorpay live payments, orders, subscriptions, refunds, and webhook attempts.
2. Run the admin billing reconciliation action or the protected reconciliation endpoint.
3. Compare latest `BillingSubscription`, `BillingOrder`, and `BillingEvent` rows with Razorpay records.
4. Confirm paid users have the expected `currentPlanId`, status, period end, and provider identifiers.
5. Investigate any active subscription without a provider subscription/order reference.

## Safety Warnings
- Do not mark a user active without payment evidence or an approved manual-prepaid record.
- Do not expose Razorpay secrets or raw webhook payload secrets in support messages.

## Verification
- Reconciliation reports no unresolved mismatches.
- Users with successful payment have the correct plan entitlement.
- Failed, refunded, or expired users do not keep paid access unless manually approved.

## Rollback or Manual Recovery
- Correct entitlement through the admin billing action with an audit note.
- For payment disputes, mark access pending or cancelled until Razorpay evidence is resolved.
- Document manual changes with user id, plan, reason, and expiry.
