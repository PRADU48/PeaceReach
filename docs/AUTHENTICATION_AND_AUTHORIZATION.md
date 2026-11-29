# Authentication and Authorization

## 1. User Authentication Lifecycle

- **Mechanism:** Email/password authentication backed by `bcryptjs` password hashes and HMAC-SHA256 JWTs (`jsonwebtoken` in Node routes, `jose` in Edge `middleware.ts`).
- **Session Cookie:** `pacereach_session_v2` (`httpOnly: true`, `sameSite: "lax"`, `secure: true` in production, `path: "/"`, `maxAge: 7 days`). Legacy cookies (`pacereach_token`, `pacereach_session`) are explicitly rejected and cleared.
- **Session Revocation:** Every JWT embeds `sessionVersion`. `getCurrentUser()` (`lib/auth.ts`) compares the token's `sessionVersion` against `getSessionVersion(userId)` (`lib/auth-session-store.ts`). Password resets, logouts, and RBAC role changes increment `sessionVersion`, invalidating all prior tokens.
- **Third-Party Login Disabled:** `/api/auth/oauth/google` and `/api/auth/oauth/callback` strictly reject `mode !== "connect"` (`403` / redirect to `/login`). Google OAuth via Supabase Auth is used exclusively by already-authenticated users to connect a Gmail sending inbox.

## 2. Authorization & Tenant Isolation

- **Middleware Gate (`middleware.ts`):** Verifies `pacereach_session_v2` on protected UI and API paths (`/dashboard`, `/campaigns`, `/inboxes`, `/templates`, `/history`, `/deliverability`, `/payments`, `/feature-center`, `/admin`, `/owner`). Enforces `ADMIN` or `SUPER_ADMIN` role on `/admin`, `/api/admin`, `/owner`, `/api/owner`.
- **Route-Level Guard (`lib/api-access.ts`):** `requireApiAccess()` verifies:
  1. Valid `pacereach_session_v2` cookie and active `sessionVersion`.
  2. Account is not compliance-locked (`enforcementLevel !== "critical"` -> `423 ACCOUNT_LOCKED`).
  3. Optional `requireLegal`: user has accepted `LEGAL_ACCEPTANCE_VERSION` (`403 LEGAL_ACCEPTANCE_REQUIRED`).
  4. Optional `requirePlan`: user has an active entitlement (`403 PLAN_REQUIRED`).
- **Tenant Isolation:** User-owned queries scope by `userId` (`SmtpAccount`, `Campaign`, `Template`, `EmailJob`, `SuppressionEntry`, etc.). `upsertSmtpAccount` scopes updates by `WHERE id = $1 AND "userId" = $2` to prevent cross-tenant IDOR overwrites.
- **RBAC (`lib/rbac.ts`, `lib/admin-access.ts`):** Roles are `USER`, `SUPPORT`, `ADMIN`, `SUPER_ADMIN`. Admin access requires either an admin role in `"UserRole"` or membership in `ADMIN_EMAILS` (which fails closed if empty in production).

## 3. CSRF, Rate Limiting & Bot Protection

- **CSRF (`lib/security.ts`):** Mutating API routes call `enforceCsrfProtection(request)`, validating `sec-fetch-site` and matching the `Origin` header against the request origin / `APP_URL` (including `www.` alternates).
- **Rate Limiting (`lib/rate-limit.ts`):** PostgreSQL-backed `RateLimitBucket` with `FOR UPDATE` locking (in-memory fallback when DB is unavailable in dev/test).
- **Signup Protection (`lib/signup-protection.ts`):** Honeypot field, minimum form age (`1,500ms`), and Cloudflare Turnstile verification (when `TURNSTILE_ENABLED` is active and `DISABLE_TURNSTILE !== "true"`).
