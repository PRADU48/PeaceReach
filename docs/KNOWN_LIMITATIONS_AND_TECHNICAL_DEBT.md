# Known Limitations and Technical Debt

1. **Drizzle ORM Partial Adoption:** `drizzle-orm` and `drizzle-kit` are in `package.json`, and `lib/db.ts` defines Drizzle tables, but runtime queries use `lib/drizzle-client.ts` (custom `pg.Pool` facade) and migrations are raw SQL in `supabase/migrations/`.
2. **Legacy `pages/` Directory:** `pages/_app.tsx`, `pages/404.tsx`, `pages/500.tsx` coexist with the Next.js 15 App Router (`app/`).
3. **In-Memory Rate Limit Fallback:** `lib/rate-limit.ts` falls back to per-process memory when PostgreSQL is unavailable; in multi-instance serverless deployments, rate limits are only global when PostgreSQL is reachable.
4. **Turnstile Bypass Environment Variable:** `DISABLE_TURNSTILE=true` is supported for emergency recovery; must remain `false`/unset in production.
5. **No Live E2E / Provider Integration Tests:** Automated tests use mocked Razorpay, mocked/local DB fallbacks, and static invariants. Live Gmail, SMTP, Razorpay, and Supabase integration is **NOT VERIFIED**.
6. **Warmup Cron Retired:** `/api/cron/warmup` is retired (returns `{ retired: true }`) and removed from `vercel.json`; warmup tracking is handled inline during campaign dispatch.
7. **Dual-Mode Local Store:** `lib/local-store.ts` persists to `.pacereach-local-store.json` in non-production when `DATABASE_URL` is absent; production fails closed if `DATABASE_URL` is missing.
