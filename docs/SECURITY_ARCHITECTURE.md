# PaceReach - Security Architecture & Controls

This document details the security model, cryptographic standards, defense-in-depth mechanisms, and data protection practices implemented across the PaceReach codebase.

---

## 1. Security Architecture Principles

- **Zero Trust Edge**: All requests passing through Next.js middleware undergo nonce generation, security header decoration, and session integrity verification.
- **Fail-Closed Entitlements**: Any unverified, expired, or missing subscription token immediately denies elevated quotas and operations.
- **Defense in Depth**: Security controls operate across multiple architectural boundaries: browser headers, middleware, API route guards, application services, and database engine policies.
- **No Fabricated Claims**: PaceReach implements rigorous, verifiable technical safeguards. We do not claim external compliance certifications (such as SOC 2 or ISO 27001) that have not been independently audited for the deploying entity.

---

## 2. Core Security Controls

### 2.1 Content Security Policy & Strict Nonce Generation
Implemented in `middleware.ts`:
- **Dynamic Nonces**: Generates a cryptographic 128-bit random nonce (`crypto.randomUUID()`) per incoming HTTP request.
- **Header Injection**: Nonce is bound to `script-src 'self' 'nonce-${nonce}'` in production, completely eliminating `unsafe-inline` and `unsafe-eval`.
- **Zero Script Injection**: Third-party scripts (Razorpay Checkout, Cloudflare Turnstile) are dynamically granted execution rights only when passing the exact per-request nonce.

### 2.2 HTTP Security Headers Matrix
Every HTTP response is decorated with hardened headers:
```http
X-Frame-Options: DENY
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
Strict-Transport-Security: max-age=63072000; includeSubDomains; preload
Permissions-Policy: camera=(), microphone=(), geolocation=()
```

### 2.3 Cryptography & Token Protection at Rest
Implemented in `lib/crypto.ts`:
- **Algorithm**: AES-256-GCM (Galois/Counter Mode), providing both confidentiality and cryptographic authenticity.
- **Payload Integrity**: Stored ciphertext contains 16-byte initialization vector (IV), encrypted ciphertext, and 16-byte authentication tag.
- **Scope of Protection**: All Google OAuth 2.0 refresh tokens, SMTP passwords, and external connection credentials stored in the `SmtpAccount` table are encrypted before persistence.

### 2.4 Cryptographic URL Signing for Tracking & Unsubscribes
Implemented in `cloudflare-worker/src/index.ts`:
- **HMAC-SHA256 Signatures**: Recipient tracking links (`/track/click`, `/track/open`, `/unsubscribe`) do not pass raw secrets in query parameters.
- **Payload Encoding**: URLs encode payload `{"action": "click", "exp": 1789..., "eventId": "..."}` signed with `TOKEN_SIGNING_SECRET`.
- **Tamper Detection**: If a recipient or scanner alters parameters, the Cloudflare Worker rejects the request with HTTP 403 before redirecting.

### 2.5 Multi-Tenant Database Isolation (Row Level Security)
PostgreSQL Row Level Security (RLS) is enabled on all tables holding user data:
- Prevents cross-tenant data leaks even in the event of an application-level query vulnerability.
- Only the authenticated `auth.uid()` tenant can read, insert, update, or delete their respective campaigns, contacts, templates, and mailboxes.

### 2.6 Route Guardrails & RBAC Enforcement
- Guardrails enforced via `lib/rbac.ts` and verified automatically in `scripts/verify-guardrails.ts`.
- All administrative routes (`/api/admin/*`) require verified `SUPER_ADMIN` or `ADMIN` roles.
- Webhook endpoints enforce secret verification in headers rather than vulnerable query parameters.
