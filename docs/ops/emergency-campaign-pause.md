# Emergency Campaign Pause

## When to Use
Use when there is suspected abuse, Gmail quota trouble, duplicate sending, webhook drift, high bounce rates, or queue instability.

## Who Can Perform It
Owner or super admin.

## Required Access
PaceReach admin system controls, Supabase access, Cloudflare Worker dashboard.

## Steps
1. Pause new campaign launches through admin system controls.
2. Disable or pause Cloudflare Cron if active jobs must stop immediately.
3. Check active campaigns and due queue jobs.
4. Mark unsafe jobs `FAILED` or leave them paused until verified.
5. Notify affected users if sends were delayed or stopped.

## Safety Warnings
- Prefer pausing over deleting queue rows.
- Do not resume until Gmail health, suppression, and retry state are reviewed.
- Do not increase send caps to catch up after an outage.

## Verification
- New launches are blocked with a safe user message.
- Queue due count stops increasing from active campaign processing.
- Admin audit logs show the pause action.

## Rollback or Manual Recovery
- Re-enable Cron and campaign launches only after the incident review.
- Resume in small batches and monitor `app_error_events`.
- Keep the daily platform cap at or below 1,000 sends after recovery.
