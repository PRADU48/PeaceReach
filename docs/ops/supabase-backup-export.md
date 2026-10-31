# Supabase Backup and Export

## When to Use
Use weekly during beta and before migrations, billing changes, or queue repair work.

## Who Can Perform It
Owner or database admin.

## Required Access
Supabase project dashboard and database credentials.

## Steps
1. Review Supabase Free database size, connection usage, and API usage.
2. Export database backup from the Supabase dashboard or CLI.
3. Store the export in the approved private location.
4. Record backup timestamp and operator.
5. Before migrations, take a fresh export and confirm it completed.

## Safety Warnings
- Backups contain personal data and campaign data; store them privately.
- Do not share dumps in chat, tickets, or public storage.
- Do not run destructive SQL without a fresh backup.

## Verification
- Export file exists in the private backup location.
- Backup timestamp is recorded.
- Supabase dashboard does not show critical size or connection pressure.

## Rollback or Manual Recovery
- Restore from the latest known-good export only after confirming data-loss impact.
- Keep checkout and campaign launches paused during restore.
- Reconcile billing and queue state after restore.
