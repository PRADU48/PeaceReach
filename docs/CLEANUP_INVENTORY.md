# Repository Cleanup Inventory

**Inspection Scope:** 400 non-generated repository files (excluding `node_modules/`, `.next/`, `.git/`, and `cloudflare-worker/node_modules/`) inspected on **2026-11-29**.

## 1. Classification Summary

| Category / Directory | Count | Classification | Action Taken |
|---|---:|---|---|
| `app/` (App Router pages, layouts, API routes, `manifest.ts`, `robots.ts`, `sitemap.ts`) | ~110 | **ACTIVE** | Preserved (`PRESERVED — REQUIRED`) |
| `pages/` (`_app.tsx`, `404.tsx`, `500.tsx`) | 3 | **ACTIVE** (legacy error pages built by Next.js) | Preserved (`PRESERVED — REQUIRED`) |
| `components/` (active UI components) | 38 | **ACTIVE** | Preserved (`PRESERVED — REQUIRED`) |
| `components/free-beta-banner.tsx`, `components/free-beta-status-card.tsx` | 2 | **POTENTIALLY UNUSED** | Retained (`RETAINED — UNCERTAIN`; optional Free Beta UI) |
| `components/tooltip.tsx` | 1 | **UNUSED — CONFIRMED** | Removed (`REMOVED — CONFIRMED UNUSED`) |
| `lib/` (active domain, auth, billing, queue, DB, mailer modules & `*.test.ts`) | ~95 | **ACTIVE** | Preserved (`PRESERVED — REQUIRED`) |
| `lib/advisory-lock.ts`, `lib/billing-monitors.ts`, `lib/entitlements-engine.ts`, `lib/queue-types.ts` | 4 | **POTENTIALLY UNUSED** | Retained (`RETAINED — UNCERTAIN`) |
| `lib/api/errors.ts`, `lib/billing/status.ts`, `lib/metrics-collector.ts`, `lib/payment-test-utils.ts`, `lib/performance.ts`, `lib/plan-service.ts`, `lib/seo.ts` | 7 | **UNUSED — CONFIRMED** / **DUPLICATE** / **OBSOLETE** | Removed (`REMOVED — CONFIRMED UNUSED`) |
| `supabase/migrations/` (`20260501_*` .. `20260707_*`) | 50 | **REQUIRED CONFIGURATION** / historical migrations | Preserved (`PRESERVED — REQUIRED`) |
| `cloudflare-worker/` (`src/index.ts`, `wrangler.toml`, `package.json`, `package-lock.json`, `tsconfig.json`) | 5 | **ACTIVE** / **REQUIRED CONFIGURATION** | Preserved (`PRESERVED — REQUIRED`) |
| `scripts/` (verification, test, env, DB, secret-rotation scripts) | 15 | **ACTIVE** (tests & ops scripts) | Preserved (`PRESERVED — REQUIRED`) |
| `public/` (`icon.svg`, `apple-icon.svg`, `pacereach-seo.svg`, `pacereach-symbol.svg`, `sample-recipients.csv`, `.well-known/`) | 6 | **ACTIVE** | Preserved (`PRESERVED — REQUIRED`) |
| `public/browserconfig.xml`, `public/manifest.json` | 2 | **OBSOLETE** / **DUPLICATE** (`app/manifest.ts` serves `/manifest.webmanifest`) | Removed (`REMOVED — CONFIRMED UNUSED`) |
| Root configs (`package.json`, `package-lock.json`, `next.config.mjs`, `tsconfig.json`, `eslint.config.mjs`, `postcss.config.mjs`, `vercel.json`, `.env.example`, `.gitignore`, `middleware.ts`, `instrumentation*.ts`) | 12 | **REQUIRED CONFIGURATION** | Preserved (`PRESERVED — REQUIRED`) |
| `docs/`, `README.md`, `BUYER-SETUP.md` | 45+ | **REQUIRED DOCUMENTATION** | Preserved & updated (`CLEANED`) |
