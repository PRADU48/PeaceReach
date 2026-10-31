-- 20260531_queue_outreach_schema.sql
-- Database schema for the queue-based cold email outreach system with Row Level Security (RLS)

-- 1. users
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. workspaces
CREATE TABLE IF NOT EXISTS workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. campaigns
CREATE TABLE IF NOT EXISTS campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  status text NOT NULL DEFAULT 'draft', -- draft, scheduled, sending, paused, completed
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. campaign_steps
CREATE TABLE IF NOT EXISTS campaign_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  step_number integer NOT NULL,
  delay_days integer NOT NULL DEFAULT 0,
  subject text NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT campaign_steps_campaign_id_step_number_key UNIQUE (campaign_id, step_number)
);

-- 5. contacts
CREATE TABLE IF NOT EXISTS contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  email text NOT NULL,
  first_name text,
  last_name text,
  company text,
  timezone text,
  status text NOT NULL DEFAULT 'active', -- active, paused, replied, bounced, unsubscribed
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT contacts_campaign_id_email_key UNIQUE (campaign_id, email)
);

-- 6. provider_accounts
CREATE TABLE IF NOT EXISTS provider_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL, -- smtp, resend, sendgrid, mailgun
  name text NOT NULL,
  credentials text NOT NULL, -- encrypted API keys or SMTP JSON
  from_email text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 7. email_accounts
CREATE TABLE IF NOT EXISTS email_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  provider_account_id uuid NOT NULL REFERENCES provider_accounts(id) ON DELETE CASCADE,
  email text NOT NULL,
  name text,
  daily_limit integer NOT NULL DEFAULT 200,
  sending_window_start text NOT NULL DEFAULT '09:00', -- HH:MM
  sending_window_end text NOT NULL DEFAULT '17:00', -- HH:MM
  timezone text NOT NULL DEFAULT 'UTC',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT email_accounts_workspace_id_email_key UNIQUE (workspace_id, email)
);

-- 8. email_jobs
CREATE TABLE IF NOT EXISTS email_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  email_account_id uuid NOT NULL REFERENCES email_accounts(id) ON DELETE CASCADE,
  campaign_step_id uuid NOT NULL REFERENCES campaign_steps(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending', -- pending, scheduled, sending, sent, failed, bounced, skipped, cancelled
  send_at timestamptz NOT NULL,
  scheduled_qstash_message_id text,
  attempt_count integer NOT NULL DEFAULT 0,
  provider_message_id text,
  error_message text,
  locked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 9. email_events
CREATE TABLE IF NOT EXISTS email_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid REFERENCES email_jobs(id) ON DELETE SET NULL,
  campaign_id uuid REFERENCES campaigns(id) ON DELETE CASCADE,
  contact_id uuid REFERENCES contacts(id) ON DELETE CASCADE,
  event_type text NOT NULL, -- sent, failed, bounced, opened, clicked, replied, unsubscribed
  provider_message_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 10. unsubscribes
CREATE TABLE IF NOT EXISTS unsubscribes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  campaign_id uuid REFERENCES campaigns(id) ON DELETE SET NULL,
  email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT unsubscribes_workspace_id_email_key UNIQUE (workspace_id, email)
);

-- 11. suppression_list
CREATE TABLE IF NOT EXISTS suppression_list (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  email text NOT NULL,
  reason text NOT NULL, -- unsubscribe, bounce, manual
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT suppression_list_workspace_id_email_key UNIQUE (workspace_id, email)
);

-- Indexes for performance & execution checks
CREATE INDEX IF NOT EXISTS email_jobs_status_send_at_idx ON email_jobs (status, send_at);
CREATE INDEX IF NOT EXISTS email_jobs_campaign_id_idx ON email_jobs (campaign_id);
CREATE INDEX IF NOT EXISTS email_jobs_contact_id_idx ON email_jobs (contact_id);
CREATE INDEX IF NOT EXISTS email_jobs_email_account_id_idx ON email_jobs (email_account_id);
CREATE INDEX IF NOT EXISTS email_jobs_user_workspace_idx ON email_jobs (user_id, workspace_id);
CREATE INDEX IF NOT EXISTS email_events_campaign_id_idx ON email_events (campaign_id);
CREATE INDEX IF NOT EXISTS email_events_contact_id_idx ON email_events (contact_id);
CREATE INDEX IF NOT EXISTS email_events_provider_message_id_idx ON email_events (provider_message_id);
CREATE INDEX IF NOT EXISTS contacts_workspace_id_idx ON contacts (workspace_id);
CREATE INDEX IF NOT EXISTS campaigns_workspace_id_idx ON campaigns (workspace_id);
CREATE INDEX IF NOT EXISTS email_accounts_provider_account_id_idx ON email_accounts (provider_account_id);

-- Enable Row Level Security (RLS)
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaign_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE provider_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE unsubscribes ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppression_list ENABLE ROW LEVEL SECURITY;

-- RLS Policies
-- Users
CREATE POLICY users_select_policy ON users FOR SELECT USING (id = auth.uid());
CREATE POLICY users_insert_policy ON users FOR INSERT WITH CHECK (id = auth.uid());
CREATE POLICY users_update_policy ON users FOR UPDATE USING (id = auth.uid());

-- Workspaces (owned by auth.uid())
CREATE POLICY workspaces_all_policy ON workspaces FOR ALL USING (owner_id = auth.uid());

-- Campaigns (created by user)
CREATE POLICY campaigns_all_policy ON campaigns FOR ALL USING (user_id = auth.uid());

-- Campaign Steps (parent campaign user_id = auth.uid())
CREATE POLICY campaign_steps_all_policy ON campaign_steps FOR ALL USING (
  campaign_id IN (
    SELECT id FROM campaigns WHERE user_id = auth.uid()
  )
);

-- Contacts (parent workspace owner = auth.uid())
CREATE POLICY contacts_all_policy ON contacts FOR ALL USING (
  workspace_id IN (
    SELECT id FROM workspaces WHERE owner_id = auth.uid()
  )
);

-- Provider Accounts (user_id = auth.uid())
CREATE POLICY provider_accounts_all_policy ON provider_accounts FOR ALL USING (user_id = auth.uid());

-- Email Accounts (parent workspace owner = auth.uid())
CREATE POLICY email_accounts_all_policy ON email_accounts FOR ALL USING (
  workspace_id IN (
    SELECT id FROM workspaces WHERE owner_id = auth.uid()
  )
);

-- Email Jobs (user_id = auth.uid())
CREATE POLICY email_jobs_all_policy ON email_jobs FOR ALL USING (user_id = auth.uid());

-- Email Events (parent campaign user_id = auth.uid())
CREATE POLICY email_events_all_policy ON email_events FOR ALL USING (
  campaign_id IN (
    SELECT id FROM campaigns WHERE user_id = auth.uid()
  )
);

-- Unsubscribes (parent workspace owner = auth.uid())
CREATE POLICY unsubscribes_all_policy ON unsubscribes FOR ALL USING (
  workspace_id IN (
    SELECT id FROM workspaces WHERE owner_id = auth.uid()
  )
);

-- Suppression List (parent workspace owner = auth.uid())
CREATE POLICY suppression_list_all_policy ON suppression_list FOR ALL USING (
  workspace_id IN (
    SELECT id FROM workspaces WHERE owner_id = auth.uid()
  )
);
