# Refund and Support Handling

## When to Use
Use for refund requests, duplicate charges, failed checkout support, disputed payments, or account cancellation.

## Who Can Perform It
Owner or billing admin.

## Required Access
Razorpay dashboard, PaceReach admin billing view, support email.

## Steps
1. Verify the requester controls the account email.
2. Locate Razorpay order/payment/subscription records.
3. Check PaceReach billing records for the same provider identifiers.
4. Process refunds only in Razorpay unless a documented manual path is required.
5. Update entitlement if access should end or be extended.
6. Send the user a concise support response with no secret or internal payload details.

## Safety Warnings
- Do not refund based only on screenshots.
- Do not expose provider secrets, webhook payloads, or internal identifiers beyond what the user already has.
- Do not keep paid access active after refund unless the owner approves a manual exception.

## Verification
- Razorpay shows the refund or support resolution status.
- PaceReach billing state matches the user’s access.
- Admin audit logs record manual entitlement changes.

## Rollback or Manual Recovery
- If a refund was issued in error, contact the user and disable access if needed.
- If access was removed in error, restore entitlement with an admin audit note.
- Reconcile billing after any manual correction.
