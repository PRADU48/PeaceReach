ALTER TABLE system_config
ADD COLUMN IF NOT EXISTS queue_processing_paused boolean NOT NULL DEFAULT false;

ALTER TABLE system_config
ADD COLUMN IF NOT EXISTS smtp_sends_disabled boolean NOT NULL DEFAULT false;
