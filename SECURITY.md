# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in **PeaceReach**, please report it responsibly **privately** rather than opening a public GitHub issue.

- **Contact**: Report security issues directly to the repository maintainer via GitHub Security Advisories (`https://github.com/PRADU48/PeaceReach/security/advisories/new`) or by emailing `developerpradhumn48@gmail.com`.
- **What to Include**:
  - A clear description of the vulnerability and potential impact.
  - Step-by-step reproduction instructions or a minimal proof of concept.
  - Affected files, routes, or configuration settings.

We aim to acknowledge receipt within **48 hours** and provide a remediation timeline once the issue is reproduced.

---

## Security Architecture & Hardening

PeaceReach includes several defense-in-depth controls documented in [docs/SECURITY_ARCHITECTURE.md](docs/SECURITY_ARCHITECTURE.md):

- **Content Security Policy**: Per-request cryptographic CSP nonces (`x-nonce`) and security headers in `middleware.ts`.
- **Authentication & RBAC**: HS256 JWT sessions (`pacereach_session_v2`) with server-side `sessionVersion` revocation and role checks (`ADMIN` / `SUPER_ADMIN`).
- **Encryption at Rest**: AES-256-GCM encryption (`lib/crypto.ts`) for stored SMTP passwords and OAuth refresh tokens.
- **SSRF Protection**: Custom SMTP host validation (`lib/smtp-security.ts`) blocking loopback, private, and link-local/metadata IP ranges, with TLS enforced.
- **Webhook & Cron Verification**: Fail-closed HMAC-SHA256 / constant-time secret verification on payment, deliverability, and worker endpoints.
- **Database Isolation**: Supabase PostgreSQL Row Level Security (RLS) across client-scoped and server-only tables.

---

## Self-Hosting Security Checklist

When self-hosting PeaceReach, always:
1. Generate unique 32-byte cryptographic secrets (`npm run rotate:secrets` or `openssl rand -hex 32`) — never reuse example or demo keys.
2. Enforce `https://` for `APP_URL` in production.
3. Keep `SUPABASE_SERVICE_ROLE_KEY`, `ENCRYPTION_KEY`, `JWT_SECRET`, and worker/webhook secrets strictly server-side.
4. Run `npm run validate:env` and `npm run audit:deps` before deploying.
