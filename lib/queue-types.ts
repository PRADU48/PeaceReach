/**
 * TypeScript definitions for the outreach queue-based architecture
 */

export interface QueueUser {
  id: string;
  email: string;
  created_at: string;
  updated_at: string;
}

export interface QueueWorkspace {
  id: string;
  name: string;
  owner_id: string;
  created_at: string;
  updated_at: string;
}

export interface QueueCampaign {
  id: string;
  workspace_id: string;
  user_id: string;
  name: string;
  status: 'draft' | 'scheduled' | 'sending' | 'paused' | 'completed';
  created_at: string;
  updated_at: string;
}

export interface QueueCampaignStep {
  id: string;
  campaign_id: string;
  step_number: number;
  delay_days: number;
  subject: string;
  body: string;
  created_at: string;
  updated_at: string;
}

export interface QueueContact {
  id: string;
  workspace_id: string;
  campaign_id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  timezone: string | null;
  status: 'active' | 'paused' | 'replied' | 'bounced' | 'unsubscribed';
  created_at: string;
  updated_at: string;
}

export interface QueueProviderAccount {
  id: string;
  workspace_id: string;
  user_id: string;
  provider: 'smtp' | 'resend' | 'sendgrid' | 'mailgun';
  name: string;
  credentials: string; // Encrypted JSON string
  from_email: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface QueueEmailAccount {
  id: string;
  workspace_id: string;
  provider_account_id: string;
  email: string;
  name: string | null;
  daily_limit: number;
  sending_window_start: string; // e.g. "09:00"
  sending_window_end: string; // e.g. "17:00"
  timezone: string;
  created_at: string;
  updated_at: string;
}

export interface QueueEmailJob {
  id: string;
  user_id: string;
  workspace_id: string;
  campaign_id: string;
  contact_id: string;
  email_account_id: string;
  campaign_step_id: string;
  status: 'pending' | 'scheduled' | 'sending' | 'sent' | 'failed' | 'bounced' | 'skipped' | 'cancelled';
  send_at: string;

  attempt_count: number;
  provider_message_id: string | null;
  error_message: string | null;
  locked_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface QueueEmailEvent {
  id: string;
  job_id: string | null;
  campaign_id: string;
  contact_id: string;
  event_type: 'sent' | 'failed' | 'bounced' | 'opened' | 'clicked' | 'replied' | 'unsubscribed';
  provider_message_id: string | null;
  metadata: Record<string, any>;
  created_at: string;
}

export interface QueueUnsubscribe {
  id: string;
  workspace_id: string;
  campaign_id: string | null;
  email: string;
  created_at: string;
}

export interface QueueSuppressionEntry {
  id: string;
  workspace_id: string;
  email: string;
  reason: 'unsubscribe' | 'bounce' | 'manual' | 'spam';
  created_at: string;
}
