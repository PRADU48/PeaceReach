# PaceReach - Operations & Maintenance Runbook

This runbook outlines standard operating procedures, maintenance schedules, telemetry monitoring, and incident response runbooks for production operators of PaceReach.

---

## 1. Daily & Weekly Operational Checklist

### Daily Checks
- **Queue Lag**: Verify `GET /api/health/ops-summary` to ensure pending jobs are executing within scheduled time windows.
- **Worker Liveness**: Check Cloudflare Dashboard -> Workers & Pages -> `pacereach-dispatch-worker` analytics for invocation errors or CPU timeouts.
- **Database Connection Saturation**: Verify Supabase database metrics -> Active Connections stay well under the pooler limit.

### Weekly Checks
- **Error Event Review**: Query the `AppErrorEvent` table for unexpected API exceptions or circuit breaker triggers.
- **OAuth Expiration / Revocation Audit**: Identify connected mailboxes in `SmtpAccount` reporting authorization errors and notify users to re-authenticate.
- **Deliverability Bounce Rate**: Inspect campaign suppression tables to ensure tenant accounts maintain bounce rates below 2%.

---

## 2. Queue Diagnostics & Stuck Job Recovery

In rare instances (such as Google API service degradation or network partitions during a dispatch lease), a job may become locked in `PROCESSING` status.

### Automated Recovery
The platform includes an automated queue recovery cron at `/api/cron/queue-recovery`. It identifies jobs stuck in `PROCESSING` status for longer than 15 minutes, resets their status to `QUEUED`, and increments the `attempts` counter.

### Manual Operator Recovery
To trigger immediate queue reconciliation:
```bash
curl -X POST https://your-domain.com/api/admin/queue/recover \
  -H "Authorization: Bearer <SUPER_ADMIN_JWT_OR_SECRET>"
```

---

## 3. Worker Diagnostics & Live Tailing

To inspect live worker execution logs in real time:
```bash
cd cloudflare-worker
npx wrangler tail pacereach-dispatch-worker
```
The output streams JSON logs of every cron execution, batch size, and dispatch outcome.

---

## 4. Emergency Procedures

### 4.1 Emergency Campaign Pause (Kill Switch)
If a user sequence experiences an unintended configuration (e.g. malformed merge tags) or is sending improperly:
1. Navigate to the Admin Dashboard -> Campaigns -> Select Campaign -> Click "Pause Campaign".
2. Or execute direct emergency pause via database:
   ```sql
   UPDATE "Campaign" SET status = 'PAUSED' WHERE id = '<CAMPAIGN_UUID>';
   UPDATE "EmailJob" SET status = 'CANCELLED' WHERE "campaignId" = '<CAMPAIGN_UUID>' AND status = 'QUEUED';
   ```

### 4.2 Temporary Suspension of All Dispatching
To halt all outgoing emails globally across the cluster without shutting down the web app:
- In Cloudflare Dashboard -> Workers -> `pacereach-dispatch-worker` -> Triggers -> Disable Cron Trigger.

---

## 5. Database Maintenance & Index Optimization

The database includes optimized indexes on high-frequency queue query paths:
- `idx_emailjob_status_sendat`: Indexes `(status, "sendAt")` for $O(\log N)$ queue leases.
- `idx_contact_campaign_status`: Fast contact filtering.

Run periodic maintenance via Supabase SQL Editor:
```sql
VACUUM ANALYZE "EmailJob";
VACUUM ANALYZE "EmailLog";
VACUUM ANALYZE "Contact";
```
