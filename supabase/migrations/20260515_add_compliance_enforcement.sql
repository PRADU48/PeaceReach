create table if not exists "ComplianceProfile" (
  "userId" text primary key,
  email text not null,
  "riskScore" integer not null default 0,
  "riskLevel" text not null default 'low',
  "enforcementLevel" text not null default 'low',
  "requiresEmailVerification" boolean not null default false,
  "emailVerifiedAt" timestamptz null,
  "sendingRestricted" boolean not null default false,
  "accountLocked" boolean not null default false,
  "manualReviewRequired" boolean not null default false,
  "sendLimitOverride" integer null,
  "reasonSummary" text null,
  "triggerCodes" text null,
  "lastEvaluatedAt" timestamptz not null default now(),
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create index if not exists "ComplianceProfile_riskLevel_idx"
  on "ComplianceProfile" ("riskLevel");

create table if not exists "ComplianceEvent" (
  id text primary key,
  "userId" text null,
  email text null,
  "emailHash" text null,
  domain text null,
  "ipHash" text null,
  "fingerprintHash" text null,
  "eventType" text not null,
  "riskDelta" integer not null default 0,
  reason text not null,
  "triggerCode" text null,
  metadata text null,
  "createdAt" timestamptz not null default now()
);

create index if not exists "ComplianceEvent_eventType_idx"
  on "ComplianceEvent" ("eventType", "createdAt");

create index if not exists "ComplianceEvent_ipHash_idx"
  on "ComplianceEvent" ("ipHash", "createdAt");

create index if not exists "ComplianceEvent_fingerprintHash_idx"
  on "ComplianceEvent" ("fingerprintHash", "createdAt");

create index if not exists "ComplianceEvent_emailHash_idx"
  on "ComplianceEvent" ("emailHash", "createdAt");

create table if not exists "ComplianceVerificationToken" (
  id text primary key,
  "userId" text not null,
  "tokenHash" text not null,
  "expiresAt" timestamptz not null,
  "usedAt" timestamptz null,
  "createdAt" timestamptz not null default now()
);

create index if not exists "ComplianceVerificationToken_tokenHash_idx"
  on "ComplianceVerificationToken" ("tokenHash");
