# Production Env Setup

## When to Use
Use before production deploys, release checks, or environment rotations.

## Who Can Perform It
Owner or deployment admin.

## Required Access
Vercel env settings, Supabase credentials, Cloudflare Worker secrets, Razorpay live keys, Google OAuth credentials.

## Steps
1. Set required app envs in Vercel using production values only.
2. Set Cloudflare Worker secrets separately; do not rely on Vercel envs for Worker runtime.
3. Keep `BETA_ADMIN_OVERRIDE_TOKEN` absent from production.
4. Keep `DISABLE_TURNSTILE` absent or set to `false`; never `true` in production.
5. Configure `PROMO_CODES_JSON='[]'` unless the owner intentionally approves a governed promo.
6. Run `npm run validate:env:prod`.
7. Run `npm run check:prod-env:redacted`.
8. Run `npm run build`.

## Safety Warnings
- Do not print secret values in tickets, logs, docs, or terminal output shared externally.
- Use only secret names and present/missing status when debugging.
- Do not use localhost URLs for `APP_URL` in production.

## Verification
- Redacted preflight reports required names present.
- Policy checks report `BETA_ADMIN_OVERRIDE_TOKEN` absent and Turnstile not disabled.
- Build does not log forbidden production override-token errors.

## Rollback or Manual Recovery
- Restore the previous provider env version from Vercel/Cloudflare dashboards.
- If a forbidden key was deployed, remove it and redeploy immediately.
- Re-run the full release gate before reopening checkout.
