# Queue Stuck-Job Recovery

## When to Use
Use when campaigns stop sending, due jobs accumulate, or jobs remain in `PROCESSING`.

## Who Can Perform It
Owner or operations admin.

## Required Access
PaceReach admin queue pages, Supabase read/write access, Cloudflare Worker dashboard.

## Steps
1. Check `/api/health/ops-summary`.
2. Review counts for due, processing, failed, and dead-letter jobs.
3. Confirm Cloudflare Cron is enabled and invoking the Worker.
4. Run the admin queue recovery action for stuck jobs.
5. Inspect jobs with 3 or more attempts before retrying.
6. Keep runs bounded: app worker uses 2 jobs per run; Cloudflare Worker defaults to 5 jobs per run.

## Safety Warnings
- Do not bulk retry failed jobs without checking suppression, unsubscribe, and Gmail health.
- Do not increase batch size during a beta incident.
- Do not bypass per-user daily caps.

## Verification
- Stuck `PROCESSING` jobs return to `PENDING` or become `FAILED` after retry limits.
- Queue backlog decreases on the next cron cycle.
- No duplicate sends are visible in email logs.

## Rollback or Manual Recovery
- Pause campaigns if retries create failures.
- Mark unsafe jobs `FAILED` with a clear reason.
- Contact affected users with the campaign id and recovery status.
