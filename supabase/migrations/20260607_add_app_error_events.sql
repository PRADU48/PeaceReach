CREATE TABLE IF NOT EXISTS app_error_events (
  id uuid PRIMARY KEY,
  request_id text NOT NULL,
  route text NOT NULL,
  method text NOT NULL,
  code text NOT NULL,
  category text NOT NULL,
  severity text NOT NULL,
  status integer NOT NULL,
  safe_message text NOT NULL,
  retryable boolean NOT NULL DEFAULT false,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  raw_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_app_error_events_created_at ON app_error_events (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_error_events_code ON app_error_events (code);
CREATE INDEX IF NOT EXISTS idx_app_error_events_severity ON app_error_events (severity);
