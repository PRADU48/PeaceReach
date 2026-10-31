# PaceReach - Database Schema & Migrations Guide

This document details the persistence architecture, table definitions, relationships, Row Level Security (RLS) policies, triggers, and clean-database bootstrap procedures for PaceReach.

---

## 1. Database Overview & Technology Stack

- **Engine**: PostgreSQL 15+ (Hosted on Supabase or self-hosted PostgreSQL).
- **Driver**: `pg` node client with custom connection pooling, exponential retry, and circuit breaker (`lib/db.ts`).
- **ORM / Client Layer**: Drizzle ORM client (`lib/drizzle-client.ts`) for schema queries and type safety, combined with raw parameterized SQL for high-performance batch queue leases (`SKIP LOCKED`).
- **Isolation Model**: Multi-tenant database design enforced at the engine level via PostgreSQL Row Level Security (RLS).

---

## 2. Entity-Relationship Overview

```
                      +-------------------+
                      |       User        |
                      +---------+---------+
                                | 1
                                |
         +----------------------+----------------------+
         |                      |                      |
         v *                    v *                    v *
+-----------------+    +-----------------+    +-------------------+
|   SmtpAccount   |    |    Campaign     |    |   Subscription    |
+-----------------+    +--------+--------+    +-------------------+
                                | 1
                                |
         +----------------------+----------------------+
         |                                             |
         v *                                           v *
+-----------------+                           +-------------------+
|     Contact     |                           |     Template      |
+--------+--------+                           +-------------------+
         | 1
         |
         v *
+-----------------+
|    EmailJob     |
+--------+--------+
         | 1
         |
         v *
+-----------------+
|    EmailLog     |
+--------+--------+
         | 1
         |
         v *
+-----------------+
|   EmailEvent    |
+-----------------+
```

---

## 3. Core Tables Specification

### 3.1 `User`
Primary tenant and user identity table.
- `id` (UUID, Primary Key): Unique tenant identifier.
- `email` (VARCHAR(255), UNIQUE, NOT NULL): User email address.
- `passwordHash` (VARCHAR(255)): Bcrypt password hash (null for pure OAuth users).
- `role` (VARCHAR(50), DEFAULT 'USER'): RBAC role (`SUPER_ADMIN`, `ADMIN`, `USER`, `MEMBER`).
- `accountStatus` (VARCHAR(50), DEFAULT 'ACTIVE'): Operational status (`ACTIVE`, `SUSPENDED`, `PENDING_VERIFICATION`).
- `createdAt` / `updatedAt` (TIMESTAMPTZ).

### 3.2 `SmtpAccount`
Connected Google Workspace / Gmail or custom SMTP sending mailboxes.
- `id` (UUID, Primary Key).
- `userId` (UUID, Foreign Key -> `User.id`, ON DELETE CASCADE).
- `fromEmail` (VARCHAR(255), NOT NULL): Connected sender address.
- `fromName` (VARCHAR(255), NOT NULL): Display sender name.
- `provider` (VARCHAR(50)): `google` or `smtp`.
- `encryptedPassword` (TEXT): AES-256-GCM encrypted JSON payload containing OAuth 2.0 access token, refresh token, and token expiration timestamp.
- `dailySentCount` (INTEGER, DEFAULT 0): Daily dispatch counter, reset automatically at midnight UTC.
- `dailyLimit` (INTEGER, DEFAULT 50): Configured maximum emails permitted from this mailbox per day.
- `warmupStage` (INTEGER, DEFAULT 1): Active warmup tier (1 to 4).
- `warmupSentCount` (INTEGER, DEFAULT 0): Lifetime warmup emails exchanged.

### 3.3 `Campaign`
Outreach campaign parent entity.
- `id` (UUID, Primary Key).
- `userId` (UUID, Foreign Key -> `User.id`, ON DELETE CASCADE).
- `name` (VARCHAR(255), NOT NULL): Human-readable campaign identifier.
- `status` (VARCHAR(50), DEFAULT 'DRAFT'): State machine (`DRAFT`, `RUNNING`, `PAUSED`, `COMPLETED`, `ARCHIVED`).
- `smtpAccountId` (UUID, Foreign Key -> `SmtpAccount.id`): Assigned primary sending mailbox.
- `dailyLimit` (INTEGER, DEFAULT 50): Pacing cap applied across all contacts in this campaign.
- `schedule` (JSONB): Active sending hours, days of week, and timezone configuration.
- `steps` (JSONB): Multi-stage sequence definitions including subject lines, body templates, wait intervals (delayDays), and variant options.

### 3.4 `Contact`
Prospect / recipient records associated with campaigns.
- `id` (UUID, Primary Key).
- `campaignId` (UUID, Foreign Key -> `Campaign.id`, ON DELETE CASCADE).
- `email` (VARCHAR(255), NOT NULL): Prospect recipient email.
- `firstName`, `lastName`, `company`, `title` (VARCHAR(255)).
- `customVariables` (JSONB): Dynamic merge tags (`{{name}}`, `{{company}}`, `{{custom_field}}`).
- `status` (VARCHAR(50), DEFAULT 'PENDING'): Current status (`PENDING`, `SENT`, `OPENED`, `CLICKED`, `REPLIED`, `BOUNCED`, `UNSUBSCRIBED`).

### 3.5 `EmailJob`
High-concurrency queue dispatch table.
- `id` (UUID, Primary Key).
- `campaignId` (UUID, Foreign Key -> `Campaign.id`, ON DELETE CASCADE).
- `contactId` (UUID, Foreign Key -> `Contact.id`, ON DELETE CASCADE).
- `smtpAccountId` (UUID, Foreign Key -> `SmtpAccount.id`).
- `stepNumber` (INTEGER, DEFAULT 1): Sequence stage being dispatched.
- `status` (VARCHAR(50), DEFAULT 'QUEUED'): Queue lifecycle (`QUEUED`, `PROCESSING`, `SENT`, `FAILED`, `CANCELLED`).
- `sendAt` (TIMESTAMPTZ, NOT NULL): Scheduled dispatch timestamp.
- `attempts` (INTEGER, DEFAULT 0): Retry attempt counter.
- `lastError` (TEXT): Diagnostic failure message for dead-letter analysis.

---

## 4. Sequential Migration Roadmap (48 Migrations)

All database schema definitions are managed via sequential SQL files located in `supabase/migrations/`:

| Index | Migration Name | Functional Purpose |
| :--- | :--- | :--- |
| `01` | `20260501_create_core_saas_schema.sql` | Base schema: Users, Campaigns, Contacts, Jobs, SmtpAccounts, Templates. |
| `02-05` | `20260512` - `20260514` | Usage event ledger, launch readiness checks, password reset tokens. |
| `06-10` | `20260515` - `20260516` | Compliance enforcement, legal acceptance tracking, deliverability system, system events. |
| `11-15` | `20260517` - `20260518` | Billing audit, production RBAC, runtime observability, trial periods, performance indexes. |
| `16-20` | `20260518` - `20260522` | Internal billing provider mapping, constraints, email outbox, reliability core redesign, schema drift reconciliation. |
| `21-25` | `20260522` - `20260525` | Security integrity hardening, free tier stability controls, promo code redemption, seat allocation. |
| `26-30` | `20260526` - `20260530` | Owner ops control center, ops toggles, account status, email log timestamps, drip sender redesign. |
| `31-35` | `20260531` - `20260602` | Queue outreach schema, scalable paid beta architecture, billing subscription mode fixes, enum cast triggers. |
| `36-40` | `20260603` - `20260607` | EmailJob enum cast repair, scheduler and sync triggers, email events triggers, contact statuses claim fixes, app error events. |
| `41-45` | `20260608` - `20260702` | Razorpay recurring wiring, billing lifecycle hardening, manual entitlement guardrails, starter limits & RPC, billing provider plans. |
| `46-48` | `20260703` - `20260705` | User plan sync to beta access, free beta access rules, update claim due email jobs function. |

---

## 5. Clean-Database Bootstrap Procedure

To instantiate a pristine database instance on your own infrastructure:

### Step 1: Initialize Database Instance
Provision a PostgreSQL 15+ database (e.g. via Supabase, AWS RDS, or local Docker).

### Step 2: Apply Migrations Sequentially
Run the migrations in alphanumeric order:
```bash
# Using Supabase CLI:
npx supabase link --project-ref your-project-ref
npx supabase db push

# Or using standard psql against direct database connection:
for f in supabase/migrations/*.sql; do
  echo "Applying $f..."
  psql "$DIRECT_URL" -f "$f"
done
```

### Step 3: Validate Connection & Schema
Run the automated database health verification script:
```bash
npm run check:db
```
The script will issue a test query and verify connection pool stability.
