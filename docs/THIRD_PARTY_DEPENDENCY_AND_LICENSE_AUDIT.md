# Third-Party Dependency and License Audit

## 1. License Summary

All direct `dependencies` and `devDependencies` in `package.json` and `cloudflare-worker/package.json` were inspected via installed `node_modules/*/package.json` manifests:

- **Permissive Licenses Only:** Every direct package uses **MIT**, **MIT-0**, **Apache-2.0**, or **MIT OR Apache-2.0**.
- **Copyleft (GPL/AGPL/LGPL):** None detected among direct dependencies.
- **Commercial Transferability:** All direct open-source dependencies permit commercial use, modification, and source-code transfer subject to preserving upstream copyright/license notices (`LICENSE` files in `node_modules` / lockfile).

## 2. Vulnerability Audit Status

- **Status: NOT VERIFIED** — `npm audit --omit=dev` could not reach the npm advisory registry in this offline sandbox environment.
- **Buyer Action Required:** Run `npm run audit:deps` (`npm audit --omit=dev --audit-level=high`) in a networked environment prior to production launch.

## 3. Notable Dependency Observations

- `drizzle-orm` and `drizzle-kit` are present in `package.json`, though runtime queries use `pg.Pool` via `lib/drizzle-client.ts` and migrations use raw SQL in `supabase/migrations/`.
- `next` is declared as `^15.3.1` in `package.json` and resolved to `15.5.25` in `package-lock.json`.
