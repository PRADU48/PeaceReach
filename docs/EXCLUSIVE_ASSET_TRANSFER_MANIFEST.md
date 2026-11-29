# Exclusive Asset Transfer Manifest

## 1. Included in Transfer Package

- **Application Source Code:** `app/`, `components/`, `lib/`, `pages/`, `public/`, `middleware.ts`, `instrumentation.ts`, `instrumentation-client.ts`, `next.config.mjs`, `tsconfig.json`, `eslint.config.mjs`, `postcss.config.mjs`.
- **Database Migrations & Config:** `supabase/migrations/` (50 SQL files), `supabase/config.toml`.
- **Cloudflare Worker Source:** `cloudflare-worker/src/index.ts`, `cloudflare-worker/wrangler.toml`, `cloudflare-worker/package.json`, `cloudflare-worker/package-lock.json`, `cloudflare-worker/tsconfig.json`.
- **Deployment & Env Templates:** `vercel.json`, `.env.example`, `.gitignore`.
- **Automated Tests & Operational Scripts:** `scripts/` and `lib/**/*.test.ts`.
- **Dependency Manifests:** `package.json`, `package-lock.json`.
- **Documentation:** `README.md`, `BUYER-SETUP.md`, and `docs/` (including architecture, security, schema, API, billing, IP provenance, and handover docs).

## 2. Explicitly Excluded from Transfer

- Secrets, API keys, `.env*` files (other than `.env.example`), OAuth client secrets, private keys, and `.pacereach-local-store.json`.
- Personal accounts (GitHub, Vercel, Supabase, Cloudflare, Google Cloud, Razorpay, domain registrars).
- Customer data (none exists; 0 customers, ₹0 revenue).
- Live hosting, DNS, or ongoing engineering support.
