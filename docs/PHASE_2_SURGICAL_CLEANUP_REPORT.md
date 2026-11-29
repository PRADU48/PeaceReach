# PaceReach — Phase 2: Evidence-Based Surgical Cleanup Report

**Date:** 2026-11-29  
**Repository:** `/Users/pradhumn48/Biz_Products/PeaceReach`  
**Buyer Staging:** `/Users/pradhumn48/.gemini/antigravity/brain/b38fb91a-c015-46cf-ab52-6f5efb7e8bd5/scratch/PaceReach-buyer-release`  
**Primary Audit Reference:** `docs/ULTRA_DEEP_UNUSED_FILES_AND_DEAD_CODE_AUDIT.md`

---

## 1. Backup Location

Before any file deletion or edit, a full timestamped recoverable backup (excluding `node_modules/`, `.next/`, `.git/`, and `cloudflare-worker/node_modules/`) was created outside the source repository:

- **Backup Directory:** `/Users/pradhumn48/.gemini/antigravity/brain/33d972e6-f023-443d-b22b-58883a4648db/scratch/PaceReach-pre-phase2-backup-20261129-1153`
- **SHA-256 Manifest:** `/Users/pradhumn48/.gemini/antigravity/brain/33d972e6-f023-443d-b22b-58883a4648db/scratch/PaceReach-pre-phase2-backup-20261129-1153.sha256` (**409** file hashes recorded prior to cleanup)

---

## 2. Files Investigated

Reinvestigated all 4 candidate files from the Phase 1 audit plus `lib/advisory-lock.ts`, `lib/entitlements-engine.ts`, `lib/db.ts`, and `next.config.mjs`:

1. `components/free-beta-banner.tsx`
2. `components/free-beta-status-card.tsx`
3. `lib/billing-monitors.ts`
4. `lib/queue-types.ts`
5. `lib/advisory-lock.ts`
6. `lib/entitlements-engine.ts`
7. `lib/db.ts` (Drizzle `db` Proxy and `pgTable` definitions)
8. `next.config.mjs` (`experimental.optimizePackageImports`)

---

## 3. Files Actually Deleted

| File Deleted | Evidence | Risk Assessment |
|---|---|---|
| `components/free-beta-banner.tsx` | 0 static/dynamic imports, 0 `rg` references to `FreeBetaBanner` or CSS class `free-beta-container` anywhere in `app/`, `components/`, `lib/`, `pages/`, `scripts/`, or `cloudflare-worker/`. | **Low** — Optional unmounted UI banner; `/api/free-beta/activate` remains intact. |
| `components/free-beta-status-card.tsx` | 0 static/dynamic imports, 0 `rg` references to `FreeBetaStatusCard` or CSS class `free-beta-status-card` in codebase. | **Low** — Optional unmounted dashboard card. |
| `lib/billing-monitors.ts` | 0 static/dynamic imports, 0 `rg` references to `runAllMonitors`, `monitorStuckWebhookClaims`, `monitorStuckEmailSends`, or `monitorDeadLetterWebhooks` in any cron, API route, worker, or test. | **Low** — Standalone monitor helpers never wired into cron routes. |
| `lib/queue-types.ts` | 0 static/dynamic imports, 0 type-only references to any of the 11 exported `Queue*` interfaces. | **None** — Pure unused TypeScript interfaces. |

**Configuration Cleanup:**
- `next.config.mjs`: Removed obsolete `optimizePackageImports: ['lucide-react', 'radix-ui'],` from `experimental` (`lucide-react` is not in `package.json`, and `radix-ui` has 0 imports across the codebase).

---

## 4. Files Retained and Why

- `lib/advisory-lock.ts` — **RETAINED:** Session-scoped `pg_try_advisory_lock` / `pg_advisory_unlock` helper on a dedicated `PoolClient`. Retained to avoid removing concurrency/locking infrastructure without architectural sign-off.
- `lib/entitlements-engine.ts` — **RETAINED:** Contains `checkFeatureEntitlement` and `checkQuotaAndIncrement`. Retained pending architectural confirmation that `lib/entitlement-resolver.ts` is the sole canonical path.
- `lib/db.ts` (including unused `db` Proxy and `pgTable` definitions) — **RETAINED:** `lib/db.ts` is imported by 39+ files for `pool` and health helpers. Because `drizzle-orm` cannot be uninstalled offline, refactoring `lib/db.ts` is deferred to an online dependency cleanup pass.
- All **50** SQL migrations in `supabase/migrations/`, all **66** API routes (including `app/api/cron/warmup/route.ts` and legacy OAuth redirects), all **4** `pages/` files, all **5** `cloudflare-worker/` files, and all **6** `public/` assets — **RETAINED**.

---

## 5. Dependencies Removed

**0** npm dependencies were removed in this phase.

**Blocker Documented:** Running `npm uninstall --dry-run --offline --cache /tmp/npm-cache @types/ms` failed with:
```text
npm error code ENOTCACHED
npm error request to https://registry.npmjs.org/@tailwindcss/oxide-wasm32-wasi/-/oxide-wasm32-wasi-4.3.3.tgz failed: cache mode is 'only-if-cached' but no cached response is available.
```
Per safety rules (never manually edit `package-lock.json` to fake consistency, and stop dependency removal if lockfile regeneration is blocked by missing network access), `package.json` and `package-lock.json` were left untouched.

---

## 6. Dependencies Retained and Why

- `@types/ms`, `drizzle-kit`, `shadcn`, `class-variance-authority`, `radix-ui` — Confirmed unused in code, but **retained in `package.json`/`package-lock.json`** until an online environment can run `npm uninstall` and regenerate `package-lock.json` cleanly.
- `drizzle-orm` — Retained because `lib/db.ts` still imports `drizzle-orm/node-postgres` and `drizzle-orm/pg-core` at top level.
- `tw-animate-css` — **ACTIVE / REQUIRED** (imported in `app/globals.css`).

---

## 7. Duplicate Implementations Addressed

All 6 overlapping domains (`lib/db.ts` vs `lib/drizzle-client.ts`, 4 plan catalogs, `lib/beta-access.ts` vs `lib/free-beta.ts`, `lib/entitlement-resolver.ts` vs `lib/entitlements-engine.ts`, `lib/advisory-lock.ts` vs `lib/persistence.ts`, and `docs/`) were re-evaluated. Per Phase 2 safety rules ("Do not perform risky database or billing refactoring in this phase"), no risky runtime consolidation was performed.

---

## 8. Documentation Changes

- Audited `README.md`, `BUYER-SETUP.md`, and all `docs/**/*.md` files for migration counts (consistently `50`), personal paths, and legal provenance disclosures.
- Buyer-facing documentation (`README.md`, `BUYER-SETUP.md`, `docs/API_REFERENCE.md`, `docs/ops/*`, etc.) contains zero `/Users/pradhumn48` machine paths.
- Internal audit/cleanup reports (`docs/ULTRA_DEEP_UNUSED_FILES_AND_DEAD_CODE_AUDIT.md` and `docs/PHASE_2_SURGICAL_CLEANUP_REPORT.md`) are kept in the source repository and **excluded** from the buyer staging directory so personal machine paths and internal audit logs are not shipped to the buyer.

---

## 9. Package and Lockfile Changes

- `package.json`: Unchanged.
- `package-lock.json`: Unchanged.
- `cloudflare-worker/package.json` & `cloudflare-worker/package-lock.json`: Unchanged.
- `next.config.mjs`: Removed `optimizePackageImports: ['lucide-react', 'radix-ui']`.

---

## 10. Verification Results (Post-Cleanup)

| Check | Command | Result |
|---|---|---|
| Lint & Typecheck | `npm run validate` | **PASSED** (`exit 0`, 0 errors) |
| Full Test Suite (10 suites incl. Worker) | `npm run test:all` | **PASSED** (`exit 0`) |
| Production Build | `npm run build` (`NODE_ENV=production next build`) | **PASSED** (`exit 0`, 103 App Router + 3 Pages Router routes) |
| Dependency Security Audit | `npm run audit:deps` | **NOT VERIFIED** (offline sandbox) |

---

## 11. Before-and-After File Counts

| Location | Before Phase 2 | After Phase 2 | Delta |
|---|---:|---:|---:|
| Source Repository (non-generated, excl. `node_modules/.next/.git`) | 409 (incl. audit report) | 405 (incl. Phase 1 & 2 audit reports) | -4 code files, +1 report |
| Buyer Staging Directory | 406 | 402 | -4 code files (audit reports excluded) |

---

## 12. Buyer Staging Comparison

Synchronized `/Users/pradhumn48/.gemini/antigravity/brain/b38fb91a-c015-46cf-ab52-6f5efb7e8bd5/scratch/PaceReach-buyer-release` using `rsync -a --delete` with exclusions for `.git`, `node_modules`, `.next`, `cloudflare-worker/node_modules`, `.env*` (preserving `.env.example`), `.pacereach-local-store.json`, `tsconfig.tsbuildinfo`, and the two internal Phase 1/2 audit reports.

`diff -rq -x node_modules -x .next -x .git` confirmed **0** missing required files and **0** content mismatches.

---

## 13. Remaining Technical Debt

1. Run `npm uninstall @types/ms drizzle-kit shadcn class-variance-authority radix-ui` in an online environment to update `package.json` and `package-lock.json`.
2. Optionally remove the unused Drizzle `db` Proxy and `pgTable` definitions from `lib/db.ts` and then `npm uninstall drizzle-orm`.
3. Commit all uncommitted working-tree changes in git before final buyer handover.

---

## 14. Remaining External Verification Blockers

- `npm run audit:deps` (requires network access to `registry.npmjs.org`)
- Live PostgreSQL/Supabase migration execution (`supabase/migrations/*`)
- Live Razorpay, Google OAuth, SMTP, Vercel, and Cloudflare Worker end-to-end verification
