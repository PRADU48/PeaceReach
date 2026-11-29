# PaceReach — Ultra-Deep Dead Code, Unused Files & Folder Audit

**Audit Date:** 2026-11-29  
**Mode:** Read-only / Audit-First (Zero source, staging, dependency, or migration files modified or deleted)  
**Repository Root:** `/Users/pradhumn48/Biz_Products/PeaceReach`  
**Buyer Staging Directory:** `/Users/pradhumn48/.gemini/antigravity/brain/b38fb91a-c015-46cf-ab52-6f5efb7e8bd5/scratch/PaceReach-buyer-release`  
**Git Branch / HEAD:** `main` @ `0130045` (`fixed some issue before handover`)

---

## 1. Executive Summary

An independent, static-analysis, import-graph, symbol-reference, and build/test verification audit was conducted across all **408 non-generated files** (141 directories) in the PaceReach source repository and all **406 files** (143 directories) in the buyer release staging directory.

### Key Findings
- **Previous cleanup verified:** All 10 files listed in `docs/FINAL_CLEANUP_REPORT.md` (`components/tooltip.tsx`, `lib/api/errors.ts`, `lib/billing/status.ts`, `lib/metrics-collector.ts`, `lib/payment-test-utils.ts`, `lib/performance.ts`, `lib/plan-service.ts`, `lib/seo.ts`, `public/browserconfig.xml`, `public/manifest.json`) are already deleted (`D` in `git status`) and have zero remaining broken imports (`0` unresolved internal imports across the codebase).
- **Working-tree vs. Git HEAD:** The repository currently has uncommitted changes in `git status`: 20 modified (`M`) files, 10 deleted (`D`) files, and 24 untracked (`??`) files (23 new `docs/*.md` files + `scripts/test-phase1-fixes.ts`). These uncommitted changes **are** already mirrored into the buyer staging directory.
- **Confirmed Dead Files:** **0** additional confirmed dead code files in `app/`, `components/`, `lib/`, `pages/`, or `cloudflare-worker/`. (Two local generated files in the source root — `.pacereach-local-store.json` and `tsconfig.tsbuildinfo` — are `GENERATED / ENVIRONMENT-SPECIFIC` and already excluded from staging.)
- **Probably Unused Files (6 previously retained files re-verified):** All **6** files (`components/free-beta-banner.tsx`, `components/free-beta-status-card.tsx`, `lib/advisory-lock.ts`, `lib/billing-monitors.ts`, `lib/entitlements-engine.ts`, `lib/queue-types.ts`) have **0 inbound imports** and **0 external symbol references** across `app/`, `components/`, `lib/`, `pages/`, `scripts/`, and `cloudflare-worker/`. We classify:
  - `components/free-beta-banner.tsx` — **PROBABLY UNUSED** (optional Free Beta UI; API routes `/api/free-beta/activate` and `/api/free-beta/status` exist)
  - `components/free-beta-status-card.tsx` — **PROBABLY UNUSED** (optional Free Beta UI)
  - `lib/billing-monitors.ts` — **PROBABLY UNUSED** (cron/health monitor helpers not wired into any cron route)
  - `lib/queue-types.ts` — **PROBABLY UNUSED** (pure TypeScript type definitions not imported anywhere)
  - `lib/advisory-lock.ts` — **UNCERTAIN — RETAIN** (infra helper for session-scoped `pg_try_advisory_lock`; `lib/persistence.ts` has `tryAcquireAdvisoryLock` separately)
  - `lib/entitlements-engine.ts` — **UNCERTAIN — RETAIN** (contains runtime `CREATE TABLE IF NOT EXISTS "DailyUsage"` DDL and overlaps with `lib/entitlement-resolver.ts`; requires architectural review before removal)
- **Retired / Legacy API Endpoint:** `app/api/cron/warmup/route.ts` is explicitly marked retired in code (`retired: true`) and omitted from `vercel.json` (**LEGACY BUT POTENTIALLY REQUIRED** — safe to keep as a benign 200/401 stub for any external cron caller).
- **Duplicate / Overlapping Implementations:** Identified in Drizzle vs. `pg.Pool` (`lib/db.ts` exports unused `db` Proxy while `lib/drizzle-client.ts` is a Prisma-shaped facade over `pg.Pool`), Plan catalogs (`lib/plans.ts`, `lib/plan-limits.ts`, `lib/plan-availability.ts`, `lib/billing/plans.ts`), Beta access (`lib/beta-access.ts` vs `lib/free-beta.ts`), Entitlements (`lib/entitlement-resolver.ts` vs `lib/entitlements-engine.ts`), Advisory locks (`lib/advisory-lock.ts` vs `lib/persistence.ts`), and overlapping `docs/*.md` files (including 3 cleanup audit reports in `docs/`).
- **Potentially Unused Dependencies:** **5** packages in `package.json` have zero direct imports or CLI usage (`class-variance-authority`, `radix-ui`, `@types/ms`, `drizzle-kit`, `shadcn`), plus 1 unused config reference in `next.config.mjs` (`lucide-react` in `optimizePackageImports`). `drizzle-orm` is imported only in `lib/db.ts` for an unused `db` Proxy.
- **Validation & Build:** `npm run validate` (`eslint` + `tsc --noEmit`), `npm run test:all` (all 10 suites including `test:worker`), and `npm run build` (`NODE_ENV=production next build`) all **PASSED** (`exit 0`).

---

## 2. Audit Scope and Limitations

### Scope Inspected
- **Source Repository:** `/Users/pradhumn48/Biz_Products/PeaceReach` (408 non-generated files excluding `node_modules/`, `.next/`, `.git/`, `cloudflare-worker/node_modules/`).
- **Buyer Staging Directory:** `/Users/pradhumn48/.gemini/antigravity/brain/b38fb91a-c015-46cf-ab52-6f5efb7e8bd5/scratch/PaceReach-buyer-release` (406 files, 143 directories; compared via `diff -rq -x node_modules -x .next -x .git`).
- **Package Manifests:** `package.json`, `package-lock.json`, `cloudflare-worker/package.json`, `cloudflare-worker/package-lock.json`.
- **Entry Points:** `app/` (App Router), `pages/` (Pages Router), `middleware.ts`, `instrumentation.ts`, `instrumentation-client.ts`, `cloudflare-worker/src/index.ts`, `vercel.json`, `scripts/*`.

### Limitations & Unverified Items
1. **Live External Services (NOT VERIFIED):** No live PostgreSQL/Supabase database, Razorpay API, Google OAuth, SMTP server, Sentry DSN, Vercel deployment, or Cloudflare Worker deployment was contacted or mutated.
2. **Offline Security Audit (`npm run audit:deps` — NOT VERIFIED):** Sandbox has no network access to the npm registry.
3. **Dynamic / Runtime-Only Reflection:** Static AST/regex import-graph analysis and text search cannot guarantee detection of external callers (webhooks, browser bookmarks, third-party OAuth callbacks, Vercel/Cloudflare crons).
4. **No Destructive Changes:** Zero files were deleted, moved, or edited.

---

## 3. Repository Inventory

| Category | Total Files | Important Entry Points | Potentially Unused / Notable |
|---|---:|---|---|
| App Router (`app/`) | 118 | `app/layout.tsx`, `app/page.tsx`, 66 `app/api/**/route.ts`, `manifest.ts`, `robots.ts`, `sitemap.ts` | `app/api/cron/warmup/route.ts` (retired stub) |
| Pages Router (`pages/`) | 4 | `pages/_app.tsx`, `pages/404.tsx`, `pages/500.tsx`, `pages/_error.tsx` | Legacy error fallback (`_app`, `404`, `500` built by Next.js) |
| Components (`components/`) | 39 | `app-nav.tsx`, `campaign-form.tsx`, `pricing-cards.tsx`, `smtp-form.tsx`, etc. | `free-beta-banner.tsx`, `free-beta-status-card.tsx` (0 imports) |
| Library / Domain (`lib/`) | 106 | `db.ts`, `drizzle-client.ts`, `auth.ts`, `campaign-queue.ts`, `billing/service.ts` | `advisory-lock.ts`, `billing-monitors.ts`, `entitlements-engine.ts`, `queue-types.ts` (0 imports); 5 `*.test.ts` |
| SQL Migrations & Supabase (`supabase/`) | 51 | `supabase/config.toml`, 50 `supabase/migrations/*.sql` | All 50 migrations preserved for fresh DB bootstrap |
| Cloudflare Worker (`cloudflare-worker/`) | 5 | `src/index.ts`, `wrangler.toml`, `package.json`, `package-lock.json`, `tsconfig.json` | Active cron worker (`* * * * *`) |
| Scripts & Tests (`scripts/`) | 14 | `validate-env.ts`, `check-db-connection.ts`, `rotate-local-secrets.ts`, 10 test/verify scripts | `scripts/stress-check.ts` (manual ops script, not in `package.json`) |
| Public Assets (`public/`) | 6 | `icon.svg`, `apple-icon.svg`, `pacereach-seo.svg`, `pacereach-symbol.svg`, `sample-recipients.csv`, `.well-known/security.txt` | All 6 accounted for |
| Documentation (`docs/`, root `*.md`) | 48 | `README.md`, `BUYER-SETUP.md`, `docs/API_REFERENCE.md`, `docs/ops/*.md` | 3 internal cleanup reports + overlapping doc pairs |
| Root Configs & Runtime | 17 | `package.json`, `next.config.mjs`, `tsconfig.json`, `vercel.json`, `middleware.ts`, `instrumentation*.ts`, `.env.example`, `.github/workflows/ci.yml` | `.pacereach-local-store.json`, `tsconfig.tsbuildinfo` (local generated) |
| **Total Non-Generated** | **408** | — | — |

---

## 4. Source vs. Staging Comparison

Direct `diff -rq -x node_modules -x .next -x .git` between `/Users/pradhumn48/Biz_Products/PeaceReach` and `/Users/pradhumn48/.gemini/antigravity/brain/b38fb91a-c015-46cf-ab52-6f5efb7e8bd5/scratch/PaceReach-buyer-release` produced:

```text
Only in /Users/pradhumn48/Biz_Products/PeaceReach: .pacereach-local-store.json
Only in /Users/pradhumn48/Biz_Products/PeaceReach: tsconfig.tsbuildinfo
```

### Comparison Findings
- **Missing files in staging:** `0` source, config, test, migration, worker, or doc files are missing.
- **Extra files in staging:** `0` extra files.
- **Different file contents:** `0` — every shared file is byte-for-byte identical.
- **Intentionally excluded from staging:** `.git/`, `node_modules/`, `.next/`, `.pacereach-local-store.json`, `tsconfig.tsbuildinfo`.
- **Important Git hygiene observation:** The source repo has uncommitted edits (`M`), deletions (`D`), and untracked `docs/*.md` + `scripts/test-phase1-fixes.ts`. Staging reflects the **working tree**, not `HEAD`. Before final handover or tagging, uncommitted changes in source should be committed cleanly.
- **Staging completeness:** **Complete** for `npm ci`, `npm run validate`, `npm run test:all`, `npm run build`, Cloudflare Worker deployment, Vercel deployment, and fresh Supabase migration execution.

---

## 5. Confirmed Dead Files

**Count in current repository:** **0** source files in `app/`, `components/`, `lib/`, `pages/`, or `cloudflare-worker/`.

*(Verification note: The 10 files previously removed in `docs/FINAL_CLEANUP_REPORT.md` — `components/tooltip.tsx`, `lib/api/errors.ts`, `lib/billing/status.ts`, `lib/metrics-collector.ts`, `lib/payment-test-utils.ts`, `lib/performance.ts`, `lib/plan-service.ts`, `lib/seo.ts`, `public/browserconfig.xml`, `public/manifest.json` — are confirmed absent from the working tree and staging, with 0 broken references.)*

---

## 6. Probably Unused Files (6-File Reinvestigation)

All 6 previously retained uncertain files were independently re-audited via static import graph (`/tmp/audit_graph.mjs`), reachability from app entry points (`/tmp/audit_reachability.mjs`), and full-text symbol search (`rg`).

### 6.1 `components/free-beta-banner.tsx` — **PROBABLY UNUSED**
1. **Exact file path:** `components/free-beta-banner.tsx`
2. **File purpose:** Client banner component for claiming a Free Beta seat via `POST /api/free-beta/activate`.
3. **Exported symbols:** `FreeBetaBanner`
4. **References found:** 0 external references (3 self-matches only).
5. **Search/analysis methods:** Static import graph, app-entrypoint reachability, `rg` symbol/filename search across `app/`, `components/`, `lib/`, `pages/`, `scripts/`, `cloudflare-worker/`.
6. **Import graph findings:** Imports `apiClient` from `@/lib/api-client`; imported by 0 files.
7. **Dynamic/framework/external usage:** Not a Next.js convention file; no dynamic `import()` references.
8. **Test references:** None.
9. **Build script references:** None.
10. **Why considered unused:** `app/pricing/page.tsx` and `app/dashboard/page.tsx` do not render `FreeBetaBanner`.
11. **Risk if removed:** Low (only removes an unmounted optional UI banner; `/api/free-beta/activate` remains intact).
12. **Recommended action:** Remove in cleanup phase if Free Beta launch UI is not planned, or wire into `/pricing` if Free Beta is active.
13. **Confidence:** High (unused in current UI); Medium (intent for future Free Beta promotion).

### 6.2 `components/free-beta-status-card.tsx` — **PROBABLY UNUSED**
1. **Exact file path:** `components/free-beta-status-card.tsx`
2. **File purpose:** Status card showing Free Beta seat allocation, entitled plan, daily cap, and Gmail status.
3. **Exported symbols:** `FreeBetaStatusCard`
4. **References found:** 0 external references.
5. **Search/analysis methods:** Static import graph, reachability, `rg` symbol/filename search.
6. **Import graph findings:** Imported by 0 files.
7. **Dynamic/framework/external usage:** None.
8. **Test references:** None.
9. **Build script references:** None.
10. **Why considered unused:** Not rendered by `app/dashboard/page.tsx` or any other page.
11. **Risk if removed:** Low.
12. **Recommended action:** Remove alongside `free-beta-banner.tsx` unless Free Beta dashboard UI is desired.
13. **Confidence:** High.

### 6.3 `lib/billing-monitors.ts` — **PROBABLY UNUSED**
1. **Exact file path:** `lib/billing-monitors.ts`
2. **File purpose:** Background monitors for stuck `CLAIMED` webhooks, stuck `SENDING` outbox rows, and `DEAD` webhook events (`runAllMonitors`, `monitorStuckWebhookClaims`, `monitorStuckEmailSends`, `monitorDeadLetterWebhooks`).
3. **Exported symbols:** `MonitorResult`, `monitorStuckWebhookClaims`, `monitorStuckEmailSends`, `monitorDeadLetterWebhooks`, `runAllMonitors`
4. **References found:** 0 external references.
5. **Search/analysis methods:** Static import graph, reachability, `rg` symbol/filename search.
6. **Import graph findings:** Imports `dbClient`, `safeCaptureMessage`, `logger`; imported by 0 files.
7. **Dynamic/framework/external usage:** Not referenced by `app/api/cron/webhooks/route.ts`, `app/api/cron/billing/route.ts`, or `app/api/cron/queue-recovery/route.ts`.
8. **Test references:** None.
9. **Build script references:** None.
10. **Why considered unused:** Intended for a cron or health check (`Intended to be called by a cron job or health check` per JSDoc) but never wired in.
11. **Risk if removed:** Low (or consider wiring `runAllMonitors` into `/api/cron/billing` or `/api/cron/webhooks` as an improvement).
12. **Recommended action:** Either wire into cron/ops monitoring or remove in cleanup phase.
13. **Confidence:** High.

### 6.4 `lib/queue-types.ts` — **PROBABLY UNUSED**
1. **Exact file path:** `lib/queue-types.ts`
2. **File purpose:** Pure TypeScript interfaces for queue-based outreach entities (`QueueUser`, `QueueWorkspace`, `QueueCampaign`, `QueueCampaignStep`, `QueueContact`, `QueueProviderAccount`, `QueueEmailAccount`, `QueueEmailJob`, `QueueEmailEvent`, `QueueUnsubscribe`, `QueueSuppressionEntry`).
3. **Exported symbols:** 11 interfaces (`Queue*`).
4. **References found:** 0 external references.
5. **Search/analysis methods:** Static import graph, reachability, `rg` symbol/filename search.
6. **Import graph findings:** 0 imports, 0 importers.
7. **Dynamic/framework/external usage:** Type-only file; erased at compile time and unimported.
8. **Test references:** None.
9. **Build script references:** None.
10. **Why considered unused:** `lib/campaign-queue.ts` and `lib/queue-ops.ts` define/use their own types.
11. **Risk if removed:** None.
12. **Recommended action:** Safe candidate for removal in a separate cleanup phase.
13. **Confidence:** High.

### 6.5 `lib/advisory-lock.ts` — **UNCERTAIN — RETAIN**
- **Exports:** `AdvisoryLockHandle`, `acquireAdvisoryLock`, `releaseAllAdvisoryLocks`
- **References:** 0 external references.
- **Why retained:** Provides dedicated-client `pg_try_advisory_lock` / `pg_advisory_unlock` lifecycle management (distinct from `lib/persistence.ts`'s `tryAcquireAdvisoryLock`). While currently unreferenced, removing concurrency/locking primitives without confirming future cron/worker plans carries unnecessary risk.

### 6.6 `lib/entitlements-engine.ts` — **UNCERTAIN — RETAIN**
- **Exports:** `checkFeatureEntitlement`, `checkQuotaAndIncrement`
- **References:** 0 external references.
- **Why retained:** Implements atomic quota checking and executes `CREATE TABLE IF NOT EXISTS "DailyUsage"` at runtime. Overlaps with `lib/entitlement-resolver.ts`, `lib/feature-access.ts`, and `lib/payment-entitlements.ts`. Retain until architecture review confirms `entitlement-resolver.ts` is the sole canonical path.

---

## 7. Duplicate and Superseded Implementations

| Domain | Implementations | Authoritative / Callers | Notes |
|---|---|---|---|
| **Database Client** | `lib/db.ts` (`pool` + unused `db` Drizzle Proxy) vs. `lib/drizzle-client.ts` (`dbClient` Prisma-shaped facade over `pool`) | Both `pool` (39 files) and `dbClient` (13 files) are active; `db` Drizzle Proxy has **0** importers | `drizzle-orm` is only imported in `lib/db.ts` for the unused `db` Proxy |
| **Plan Catalogs** | `lib/plans.ts`, `lib/plan-limits.ts`, `lib/plan-availability.ts`, `lib/billing/plans.ts` | `plans.ts`, `plan-limits.ts`, `plan-availability.ts` are widely used; `lib/billing/plans.ts` is used only by `lib/billing/providers/razorpay.ts` & `app/api/payments/create-order/route.ts` | Overlapping plan definitions; keep all for now |
| **Beta Access** | `lib/beta-access.ts` vs. `lib/free-beta.ts` | `beta-access.ts` used in signup/create-order/ops-summary; `free-beta.ts` used in `free-beta/*` & `entitlement-resolver.ts` | Distinct tables (`BetaSeatAllocation` vs `beta_access`) |
| **Entitlements** | `lib/entitlement-resolver.ts` vs. `lib/entitlements-engine.ts` | `entitlement-resolver.ts` is authoritative; `entitlements-engine.ts` has 0 callers | `entitlements-engine.ts` is superseded |
| **Advisory Locks** | `lib/persistence.ts` (`tryAcquireAdvisoryLock`) vs. `lib/advisory-lock.ts` (`acquireAdvisoryLock`) | Neither has active callers; `advisory-lock.ts` is standalone | Keep until locking strategy is standardized |
| **Cleanup / Handover Docs** | `docs/CLEANUP_INVENTORY.md`, `docs/DEPENDENCY_CLEANUP_REPORT.md`, `docs/FINAL_CLEANUP_REPORT.md` + 8 overlapping doc pairs | `README.md`, `BUYER-SETUP.md`, `docs/API_REFERENCE.md`, `docs/ops/*` | Internal cleanup reports in `docs/` are meta-artifacts from prior audit |

---

## 8. Legacy Code Investigation

- **Pages Router (`pages/_app.tsx`, `pages/404.tsx`, `pages/500.tsx`, `pages/_error.tsx`):**
  - **Classification:** **ACTIVE / REQUIRED** (for `_app`, `404`, `500`, built by `next build` as Pages Router fallback routes) and **LEGACY BUT POTENTIALLY REQUIRED** (`_error.tsx`). Do not delete without verifying Next.js 15 hybrid error-boundary behavior.
- **OAuth Legacy Aliases (`app/api/auth/callback/google/route.ts`, `app/api/auth/gmail/route.ts`, `app/api/auth/gmail/callback/route.ts`):**
  - **Classification:** **LEGACY BUT POTENTIALLY REQUIRED**. All 3 are 9–10 line `NextResponse.redirect()` wrappers forwarding to `/api/auth/oauth/google` or `/api/auth/oauth/callback` with `mode=connect`. Essential for backwards compatibility with existing Google Cloud Console redirect URIs.
- **Retired Warmup Cron (`app/api/cron/warmup/route.ts`):**
  - **Classification:** **LEGACY BUT POTENTIALLY REQUIRED**. Returns `{ success: true, retired: true }` after `isValidCronRequest(request)`. Not scheduled in `vercel.json`. Safe to keep or remove only after confirming no external cron pings it.

---

## 9. Unused Dependency Candidates

| Package (`package.json`) | Section | Classification | Evidence |
|---|---|---|---|
| `class-variance-authority` (`^0.7.1`) | `dependencies` | **POSSIBLY UNUSED** | 0 imports in codebase |
| `radix-ui` (`^1.4.3`) | `dependencies` | **POSSIBLY UNUSED** | 0 imports; only listed in `next.config.mjs` `optimizePackageImports` |
| `@types/ms` (`^2.1.0`) | `devDependencies` | **CONFIRMED UNUSED** | 0 imports; `ms` is not installed |
| `drizzle-kit` (`^0.31.10`) | `devDependencies` | **CONFIRMED UNUSED** | 0 config files, 0 scripts, 0 references; migrations are raw SQL |
| `shadcn` (`^4.7.0`) | `devDependencies` | **CONFIRMED UNUSED** | 0 `components.json`, 0 scripts, 0 references |
| `drizzle-orm` (`^0.45.2`) | `dependencies` | **UNCERTAIN (CODE-BOUND)** | Imported only in `lib/db.ts` for unused `db` Proxy; cannot uninstall without editing `lib/db.ts` |
| `lucide-react` | `next.config.mjs` only | **UNUSED CONFIG ENTRY** | Listed in `optimizePackageImports` in `next.config.mjs`, not in `package.json` |
| `tw-animate-css` (`^1.4.0`) | `dependencies` | **ACTIVE / REQUIRED** | Imported via `@import "tw-animate-css";` in `app/globals.css` |

All other dependencies in `package.json` and `cloudflare-worker/package.json` are **ACTIVE / REQUIRED**.

---

## 10. Unused Assets and Styles

All **6** files in `public/` and **2** CSS files (`app/globals.css`, `app/styles/landing.css`) are **ACTIVE / REQUIRED**:
- `public/pacereach-symbol.svg` — referenced in `app/layout.tsx`, error pages, `app/not-found.tsx`, `pages/*`.
- `public/icon.svg` — referenced in `app/layout.tsx`, `app/manifest.ts`.
- `public/apple-icon.svg` — referenced in `app/layout.tsx`.
- `public/pacereach-seo.svg` — referenced in `app/layout.tsx`, `lib/metadata.ts`.
- `public/sample-recipients.csv` — referenced in `lib/outreach-playbooks.ts`.
- `public/.well-known/security.txt` — standard security disclosure endpoint (`/.well-known/security.txt`).
- `app/globals.css` & `app/styles/landing.css` — imported in `app/layout.tsx` (and `pages/_app.tsx`).

**Unused assets found:** **0**.

---

## 11. API and Route Investigation

Out of **66** API routes in `app/api/**/route.ts`, **55** have direct internal string references in `app/`, `components/`, `lib/`, `scripts/`, `vercel.json`, or `cloudflare-worker/`. The **11** routes with 0 internal string references are:
1. `/api/auth/callback/google` — External OAuth redirect URI (**LEGACY BUT POTENTIALLY REQUIRED**).
2. `/api/auth/gmail` — Legacy Gmail OAuth alias (**LEGACY BUT POTENTIALLY REQUIRED**).
3. `/api/auth/gmail/callback` — Legacy Gmail OAuth callback alias (**LEGACY BUT POTENTIALLY REQUIRED**).
4. `/api/free-beta/status` — Public/authenticated Free Beta status endpoint (**ACTIVE / API**).
5. `/api/admin/free-beta` — Admin Free Beta management endpoint (**ACTIVE / API**).
6. `/api/db/health` — Database health check endpoint (**ACTIVE / OPS**).
7. `/api/health/ops-summary` — Ops summary health endpoint (**ACTIVE / OPS**).
8. `/api/internal/perf-report` — Admin-gated performance report endpoint (**ACTIVE / OPS**).
9. `/api/payments/subscription/cancel` — Subscription cancellation endpoint (**ACTIVE / BILLING**).
10. `/api/payments/subscription/change` — Subscription plan change endpoint (**ACTIVE / BILLING**).
11. `/api/warmup` — Plan-gated warmup check endpoint (**ACTIVE / API**).

None of these 11 should be deleted solely for lacking frontend `fetch()` callers.

---

## 12. Database and Migration Findings

- **SQL Migrations (`supabase/migrations/`):** **50** `.sql` files from `20260501_create_core_saas_schema.sql` through `20260707_email_events_provider_event_id_unique.sql`.
- **Ordering:** Lexicographically ordered by `YYYYMMDD_` prefix. There are 11 dates with 2–4 files sharing the same `YYYYMMDD_` prefix (e.g., `20260517_*` has 4 files); within each date, alphabetical ordering is deterministic.
- **Retention:** **ALL 50 migrations MUST BE RETAINED** for fresh database provisioning.
- **Database Clients:** Runtime queries use `pg.Pool` (`lib/db.ts`) and `dbClient` (`lib/drizzle-client.ts`). The Drizzle `db` Proxy in `lib/db.ts` has 0 callers.
- **`supabase/config.toml`:** Retained for local Supabase CLI compatibility (**ACTIVE / REQUIRED CONFIGURATION**).

---

## 13. Worker and Cron Findings

- **Cloudflare Worker (`cloudflare-worker/`):** `src/index.ts` (scheduled `* * * * *` via `wrangler.toml`), `tsconfig.json`, `package.json`, `package-lock.json` — **ACTIVE / REQUIRED**. `npm run test:worker` passed.
- **Vercel Crons (`vercel.json`):** 3 scheduled routes (`/api/cron/webhooks`, `/api/cron/queue-recovery`, `/api/cron/billing`) — **ACTIVE / REQUIRED**.
- **Unscheduled Cron (`app/api/cron/warmup/route.ts`):** Explicitly retired stub — **LEGACY BUT POTENTIALLY REQUIRED**.

---

## 14. Test and Script Findings

- **Scripts (`scripts/`):** 14 TypeScript scripts. 13 are wired into `package.json` scripts (`validate:env`, `check:db`, `rotate:secrets`, `test:*`). `scripts/stress-check.ts` is a standalone manual load-testing utility (`STRESS_BASE_URL`) — **ACTIVE / OPS UTILITY**.
- **Unit Tests (`lib/**/*.test.ts`):** 5 test files, all executed by `npm run test:billing`.
- **CI (`.github/workflows/ci.yml`):** Executes `typecheck`, `cloudflare-worker` `typecheck`, `lint`, `audit:deps`, 8 test commands, and `build`.
- **Verified Local Results:**
  - `npm run validate` (`eslint .` + `tsc --noEmit`): **PASSED** (0 errors)
  - `npm run test:all` (all 10 suites): **PASSED**
  - `npm run build` (`NODE_ENV=production next build`): **PASSED** (103 App Router + 3 Pages Router routes)

---

## 15. Buyer Staging Recommendations

1. **Commit uncommitted source changes** before generating the final buyer ZIP/repo snapshot so `git status` is clean and staging matches `HEAD`.
2. **Exclude internal audit meta-docs from buyer package** (optional): `docs/CLEANUP_INVENTORY.md`, `docs/DEPENDENCY_CLEANUP_REPORT.md`, `docs/FINAL_CLEANUP_REPORT.md`, and this audit report are internal due-diligence/cleanup logs rather than buyer product documentation.
3. **Keep `.pacereach-local-store.json` and `tsconfig.tsbuildinfo` excluded** (already excluded from staging).

---

## 16. Security and Operational Risks

- **No secrets or local paths leaked** into staging (`diff -rq` confirmed no `.env`, no `.pacereach-local-store.json`, no `.git`).
- **Runtime DDL in unused file:** `lib/entitlements-engine.ts` executes `CREATE TABLE IF NOT EXISTS "DailyUsage"` at runtime if ever called.
- **Unverified offline:** `npm run audit:deps` (**NOT VERIFIED** offline) and live DB/SMTP/Razorpay/OAuth/Cloudflare integrations (**NOT VERIFIED**).

---

## 17. Files That Must Not Be Removed

- All **50** files in `supabase/migrations/`
- `app/api/auth/callback/google/route.ts`, `app/api/auth/gmail/route.ts`, `app/api/auth/gmail/callback/route.ts`
- All **11** API routes without internal callers (see Section 11)
- `pages/_app.tsx`, `pages/404.tsx`, `pages/500.tsx`
- `public/.well-known/security.txt` and all **5** other `public/` assets
- `cloudflare-worker/*` and `vercel.json`
- `lib/db.ts` and `lib/drizzle-client.ts`

---

## 18. Recommended Removal Priority (For Future Cleanup Phase)

1. **Priority 1 (Zero-risk devDependencies):** `@types/ms`, `drizzle-kit`, `shadcn` (update `package.json` & `package-lock.json` when online).
2. **Priority 2 (Zero-risk unused type/UI/monitor files):** `lib/queue-types.ts`, `components/free-beta-banner.tsx`, `components/free-beta-status-card.tsx`, `lib/billing-monitors.ts` (if not wiring into cron).
3. **Priority 3 (Config & dependency cleanup):** Remove `lucide-react` and `radix-ui` from `next.config.mjs` `optimizePackageImports`; evaluate removing `radix-ui` and `class-variance-authority` from `dependencies`.
4. **Priority 4 (Docs consolidation):** Archive or exclude internal `docs/*CLEANUP*` reports from the buyer handover package.

---

## 19. Summary Table & Totals

| File / Folder | Category | Classification | Evidence | Risk if Removed | Recommendation | Confidence |
|---|---|---|---|---|---|---|
| `components/free-beta-banner.tsx` | Component | **PROBABLY UNUSED** | 0 imports, 0 `rg` refs | Low | Remove if Free Beta UI retired | High |
| `components/free-beta-status-card.tsx` | Component | **PROBABLY UNUSED** | 0 imports, 0 `rg` refs | Low | Remove if Free Beta UI retired | High |
| `lib/billing-monitors.ts` | Lib / Billing | **PROBABLY UNUSED** | 0 imports, 0 `rg` refs | Low | Wire to cron or remove | High |
| `lib/queue-types.ts` | Lib / Types | **PROBABLY UNUSED** | 0 imports, 0 `rg` refs | None | Safe to remove | High |
| `lib/advisory-lock.ts` | Lib / DB | **UNCERTAIN — RETAIN** | 0 imports; overlaps `persistence.ts` | Medium | Retain pending lock review | Medium |
| `lib/entitlements-engine.ts` | Lib / Billing | **UNCERTAIN — RETAIN** | 0 imports; overlaps `entitlement-resolver.ts` | Medium | Retain pending arch review | Medium |
| `app/api/cron/warmup/route.ts` | API / Cron | **LEGACY BUT POTENTIALLY REQUIRED** | Explicit `retired: true` stub | Low | Retain as benign stub | High |
| `app/api/auth/callback/google/route.ts` | API / Auth | **LEGACY BUT POTENTIALLY REQUIRED** | Redirects to `/api/auth/oauth/callback` | High | Retain for OAuth compat | High |
| `app/api/auth/gmail/route.ts` & `callback/route.ts` | API / Auth | **LEGACY BUT POTENTIALLY REQUIRED** | Redirects to `/api/auth/oauth/*` | High | Retain for OAuth compat | High |
| `pages/_error.tsx` | Pages Router | **LEGACY BUT POTENTIALLY REQUIRED** | Legacy Pages error fallback | Medium | Retain | Medium |
| `lib/db.ts` (`db` Proxy) & `drizzle-orm` | Lib / Dep | **DUPLICATE / SUPERSEDED** | `db` Proxy has 0 callers; `pool` & `dbClient` used | High if `db.ts` deleted | Keep `lib/db.ts`; refactor `db` later | High |
| `drizzle-kit`, `shadcn`, `@types/ms` | `devDependencies` | **CONFIRMED DEAD** (deps) | 0 imports, 0 configs, 0 scripts | None | Safe to uninstall | High |
| `class-variance-authority`, `radix-ui` | `dependencies` | **PROBABLY UNUSED** (deps) | 0 imports (`radix-ui` in `next.config.mjs` only) | Low | Verify & uninstall | High |
| `.pacereach-local-store.json`, `tsconfig.tsbuildinfo` | Root local | **GENERATED / ENVIRONMENT-SPECIFIC** | Excluded from staging & `.gitignore` | None | Keep excluded from staging | High |

### Category Totals
- **Confirmed dead files (in current repo):** 0
- **Probably unused files:** 4 (`components/free-beta-banner.tsx`, `components/free-beta-status-card.tsx`, `lib/billing-monitors.ts`, `lib/queue-types.ts`)
- **Duplicate / superseded implementations:** 6 domains (DB client facade, plan catalogs, beta access, entitlements, advisory locks, overlapping docs)
- **Legacy files:** 5 (`app/api/cron/warmup/route.ts`, `app/api/auth/callback/google/route.ts`, `app/api/auth/gmail/route.ts`, `app/api/auth/gmail/callback/route.ts`, `pages/_error.tsx`)
- **Uncertain files (retain):** 2 (`lib/advisory-lock.ts`, `lib/entitlements-engine.ts`)
- **Active / required files:** 395 (including 50 SQL migrations, 66 API routes, 5 worker files, 6 public assets)
- **Generated / local files:** 2 (`.pacereach-local-store.json`, `tsconfig.tsbuildinfo`)
- **Potentially removable dependencies:** 5 (`@types/ms`, `drizzle-kit`, `shadcn`, `class-variance-authority`, `radix-ui`; plus `drizzle-orm` if `lib/db.ts` is refactored)
- **Potentially removable assets:** 0

---

## 20. Final Recommendations

1. **Do not delete any files in `app/`, `pages/`, `supabase/migrations/`, `public/`, or `cloudflare-worker/`** — all critical runtime paths are verified and `validate`, `test:all`, and `build` pass.
2. **Commit the current clean working tree** in `/Users/pradhumn48/Biz_Products/PeaceReach` so git history matches the buyer staging folder.
3. **In a separate authorized cleanup pass**, remove the 4 probably unused files (`lib/queue-types.ts`, `lib/billing-monitors.ts`, `components/free-beta-banner.tsx`, `components/free-beta-status-card.tsx`) and the 5 unused npm packages (`@types/ms`, `drizzle-kit`, `shadcn`, `class-variance-authority`, `radix-ui`), then re-run `npm run validate && npm run test:all && npm run build`.
