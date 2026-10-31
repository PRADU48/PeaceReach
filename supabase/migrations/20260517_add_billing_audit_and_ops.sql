CREATE TABLE IF NOT EXISTS "BillingAuditLog" (
  id text PRIMARY KEY,
  "actorUserId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
  "targetUserId" text REFERENCES "User"(id) ON DELETE SET NULL,
  action text NOT NULL,
  "entityType" text NOT NULL,
  "entityId" text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  "requestId" text,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "BillingAuditLog_actor_createdAt_idx"
  ON "BillingAuditLog" ("actorUserId", "createdAt");

CREATE INDEX IF NOT EXISTS "BillingAuditLog_action_createdAt_idx"
  ON "BillingAuditLog" (action, "createdAt");

