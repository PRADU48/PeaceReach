-- Add provider_event_id column and partial unique index for idempotent email webhook ingestion
ALTER TABLE email_events
  ADD COLUMN IF NOT EXISTS provider_event_id text;

CREATE UNIQUE INDEX IF NOT EXISTS email_events_provider_event_id_uidx
  ON email_events (provider_event_id)
  WHERE provider_event_id IS NOT NULL;
