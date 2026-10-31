# PaceReach - Known Technical Limitations & Architecture Assumptions

This document explicitly details the architectural boundaries, provider constraints, third-party platform limitations, and operational assumptions of the PaceReach software.

---

## 1. Google Cloud Platform & Gmail API Constraints

### 1.1 Google App Verification Prerequisite for Public Multi-Tenant SaaS
- **Internal / Private Use**: If your organization intends to use PaceReach strictly for internal teams within your own Google Workspace domain, OAuth consent screen can be configured as **Internal**. No Google verification or security assessment is required.
- **External Public SaaS**: If offering PaceReach as a public commercial service to arbitrary external Google users, Google Cloud requires **OAuth App Verification** (and an annual CASA Tier 2/Tier 3 security assessment for restricted scopes `gmail.send` and `gmail.readonly`). Until verified, unverified apps can operate in "Testing" mode with up to 100 designated test accounts.

### 1.2 Google Workspace Daily Email Quotas
- Google enforces strict hard caps on daily message dispatch:
  - Paid Google Workspace accounts: 2,000 messages / 24-hour period.
  - Personal `@gmail.com` accounts: 500 messages / 24-hour period.
- PaceReach enforces conservative platform caps (Lite: 50/day; Starter: 250/day per user) specifically to guarantee accounts operate well below Google rate limits.

---

## 2. Infrastructure & Persistence Constraints

### 2.1 Serverless PostgreSQL Connection Limits
- Because Next.js executes in a serverless environment where instances scale horizontally, connecting directly to PostgreSQL (port 5432) can rapidly exhaust the database connection limit.
- **Operational Requirement**: In production, `DATABASE_URL` must point to a connection pooler operating in **transaction mode** (e.g., Supabase Supavisor port 6543, PgBouncer, or AWS RDS Proxy). The platform includes connection pool capping (`max: 2` per serverless container) in `lib/db.ts`.

### 2.2 Cloudflare Worker Cron Scheduling Frequency
- The dispatch scheduler uses Cloudflare Worker Crons (`* * * * *`, executing every 60 seconds).
- Under the standard Cloudflare free plan, cron triggers run approximately once per minute. For sub-minute dispatching or enterprise-scale queue velocity, batch sizes (`DISPATCH_BATCH_SIZE`) should be increased or multiple worker instances configured.
- Race conditions during concurrent worker leases are completely prevented by PostgreSQL `SELECT ... FOR UPDATE SKIP LOCKED`.

---

## 3. Deliverability Assumptions

- **DNS Alignment**: PaceReach requires the customer's sending domain to possess valid SPF (`v=spf1 include:_spf.google.com ~all`), DKIM, and DMARC records. PaceReach provides diagnostic checking via `/api/domain/health`, but DNS configuration must be executed at the domain registrar.
- **Deliverability Guarantees**: Inbox delivery is fundamentally determined by domain age, sender reputation, recipient engagement, and message content quality. The software provides deliverability tooling, warmup routines, and pacing controls, but cannot guarantee inbox delivery.
