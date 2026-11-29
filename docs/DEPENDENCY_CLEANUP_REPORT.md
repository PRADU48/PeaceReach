# Dependency Cleanup Report

## 1. Root `package.json` Audit

- **Runtime `dependencies` (21 packages):** All 21 packages (`next`, `react`, `react-dom`, `@supabase/ssr`, `@supabase/supabase-js`, `pg`, `drizzle-orm`, `nodemailer`, `jsonwebtoken`, `jose`, `bcryptjs`, `zod`, `radix-ui`, `chart.js`, `react-chartjs-2`, `clsx`, `tailwind-merge`, `class-variance-authority`, `tw-animate-css`, `@tailwindcss/postcss`, `autoprefixer`) are actively referenced by source or CSS/PostCSS build config (`PRESERVED — REQUIRED`).
- **`devDependencies` (19 packages):**
  - Core build/lint/test tools (`typescript`, `eslint`, `eslint-config-next`, `@eslint/eslintrc`, `typescript-eslint`, `tailwindcss`, `postcss`, `tsx`, `babel-plugin-react-compiler`, `@types/node`, `@types/react`, `@types/react-dom`, `@types/bcryptjs`, `@types/jsonwebtoken`, `@types/nodemailer`, `@types/pg`): **PRESERVED — REQUIRED**.
  - `@types/ms`: **RETAINED — UNCERTAIN** (no direct `ms` import found; retained in `package.json` rather than running `npm uninstall` offline to preserve `package-lock.json` integrity).
  - `drizzle-kit` & `shadcn`: **RETAINED — UNCERTAIN** (CLI dev tools; not imported in runtime code, retained to avoid lockfile drift).

## 2. Cloudflare Worker `cloudflare-worker/package.json` Audit

- `dependencies`: None.
- `devDependencies`: `@cloudflare/workers-types`, `typescript`, `wrangler` — all **PRESERVED — REQUIRED**.

## 3. Vulnerability Audit

- `npm audit --omit=dev` is **NOT VERIFIED** in this offline environment (no npm registry access). Buyer must run `npm run audit:deps` with network access.
