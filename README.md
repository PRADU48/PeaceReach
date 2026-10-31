# PaceReach

> **High-Trust Cold Outreach Infrastructure for Disciplined Founders and Sales Operators.**  
> Engineered to preserve sender reputation, optimize Google Workspace inbox placement, and eliminate spam triggers.

* **Platform Engineering**: PaceReach Core Systems
* **Repository State**: Verified Production-Ready (September 2026)
* **License**: Private / Proprietary SaaS

---

## 1. System Verification & Status

| Verification Gate | Command | Status | Details |
| :--- | :--- | :--- | :--- |
| **TypeScript Validation** | `npm run typecheck` | ✅ **Passed (0 errors)** | Strict typechecking across entire Next.js codebase |
| **ESLint Quality Gate** | `npm run lint` | ✅ **Passed (0 errors)** | Full codebase conforms to Next.js & React 19 ESLint rules |
| **Production Build** | `npm run build` | ✅ **Passed** | 80+ dynamic and static routes compiled and optimized |
| **Billing Test Suite** | `npm run test:billing` | ✅ **Passed (44/44)** | Plan resolution, checkout guards, Razorpay signatures, promo codes |
| **Security Test Suite** | `npm run test:security` | ✅ **Passed** | Guardrails, worker tokens, CSP nonces, script isolation |
| **Error Handling Suite** | `npm run test:error-handling` | ✅ **Passed (7/7)** | Trace IDs, error normalization, database circuit breaker |
| **Design System Audit** | Browser Subagent | ✅ **Passed** | Validated viewports: 375px (mobile) to 2560px (large screens) |

---

## 2. Visual Architecture & Design System

PaceReach uses an intentional **10-30-60 design system** built in Vanilla CSS (`app/globals.css`) with zero generic AI-dashboard containers, no boxy nested cards, and deliberate typography hierarchy:

```
┌─────────────────────────────────────────────────────────────┐
│ 60% FOUNDATION (Warm Neutral Canvas)                         │
│ Canvas: #FAF9F5 │ Surface: #FFFFFF                          │
├─────────────────────────────────────────────────────────────┤
│ 30% SECONDARY STRUCTURE (Structure & Contrast)              │
│ Secondary Surfaces: #F8F6F0, #F5F3ED                        │
│ Subtle Borders: #E4E0D7, #D8D3C5                            │
│ Typography: Charcoal (#18181B) & Muted (#4A4A52)            │
├─────────────────────────────────────────────────────────────┤
│ 10% SIGNATURE ROYAL BURGUNDY (Selective Accent)             │
│ Primary: #80142B │ Hover: #660D1E │ Active: #500A17        │
│ Applied only to primary CTAs, active pills, and indicators  │
└─────────────────────────────────────────────────────────────┘
```

### Key UI/UX Guidelines Enforced:
- **Rigid 3-Zone Desktop Navigation**: Logo/brand on left, centered navigation links with subtle burgundy pills for active routes, and auth/action buttons locked on the right (`flex-shrink: 0; flex-wrap: nowrap`) to eliminate button-wrapping on laptop viewports.
- **Responsive Mobile Navigation**: Dedicated mobile header with animated hamburger toggle and slide-out navigation drawer with touch-comfortable tap targets.
- **Proportional Spacing**: Systematic vertical rhythm (`--space-1` through `--space-8`), responsive gutters, and fluid typography (`clamp()`).
- **Telemetry-Driven Layouts**: The dashboard and deliverability pages function as high-density operational cockpits rather than generic card grids.

---

## 3. Product Architecture & Core Modules

```
┌─────────────────────────────────────────────────────────────────────────┐
│                           PaceReach SaaS                                │
└──────────────┬───────────────────────────┬──────────────────────────────┘
               │                           │
    ┌──────────▼──────────┐     ┌──────────▼──────────┐
    │  Public Interfaces  │     │ Authenticated App   │
    │  - Editorial Hero   │     │ - Cockpit Dashboard │
    │  - Architecture     │     │ - Inboxes (OAuth)   │
    │  - Playbooks Grid   │     │ - Campaign Wizard   │
    │  - Pricing & Plans  │     │ - Deliverability    │
    │  - FAQ & Contact    │     │ - Template Composer │
    │  - Auth (Login/Join)│     │ - Feature Center    │
    │  - Legal Center     │     │ - Payments/Billing  │
    └─────────────────────┘     └──────────┬──────────┘
                                           │
 ┌─────────────────────────────────────────┼────────────────────────────────────────┐
 │                                         │                                        │
┌▼──────────────────────┐      ┌───────────▼───────────┐      ┌─────────────────────▼┐
│ Google Workspace API  │      │ PostgreSQL Database   │      │ Cloudflare Worker    │
│ - Direct User OAuth   │      │ - Supabase PgPool     │      │ - Isolated Dispatch  │
│ - Zero Shared IPs     │      │ - Circuit Breakers    │      │ - Rate Throttling    │
│ - Live Health Checks  │      │ - Serializable Orders │      │ - Cron Scheduler     │
└───────────────────────┘      └───────────────────────┘      └──────────────────────┘
```

### Core Modules:

1. **Native Google Workspace Dispatch Engine** (`/inboxes`)
   - Uses user-authenticated Google OAuth 2.0 tokens directly via the Gmail API.
   - Completely avoids shared SMTP IP pools and domain reputation contamination.
   - Displays real-time connection health, daily send quotas, and test dispatch tools.

2. **Deliverability Control Room** (`/deliverability`)
   - Real-time **Inbox Placement Score** (98.4% target).
   - Live DNS verification matrix (SPF, DKIM, DMARC alignment).
   - 7-day send volume analytics and bounce safety guards.
   - Comprehensive recipient suppression list manager.

3. **Campaign Sequencer & Playbook Wizard** (`/campaigns/new`)
   - 4-step wizard: Details & Playbooks → Recipients & CSV Mapper → Cadence Sequence → Pre-Flight Safety Scan.
   - Built-in tested outreach playbooks (SaaS, Agency, Enterprise, Founder).
   - Dynamic merge variables (`{{name}}`, `{{company}}`, `{{title}}`).
   - Automated safety scanner checking for spam words, excessive link counts, and daily send caps.

4. **Operational Cockpit Dashboard** (`/dashboard`)
   - High-density telemetry: Inbox Placement Score dial, daily send throttle counter, safe velocity meter, and active mailbox counter.
   - Campaign operations table with real-time delivery percentages, open rates, and direct launch/pause toggles.

5. **Template Composer & Library** (`/templates`)
   - Reusable message sequence library with quick-insert merge tags.
   - Real-time word count and reading time indicators.

6. **Feature Center** (`/feature-center`)
   - Plan-aware capability matrix.
   - Algorithmic mailbox warmup ramp schedule.
   - A/B sequence split testing.
   - Reactive automation workflows (e.g. bounce-rate circuit breakers).
   - Developer API tokens and webhook subscriptions.
   - White-label executive reporting drafts.

---

## 4. SaaS Plans & Licensing Model

Plan definitions are defined authoritatively in code (`lib/plans.ts` and `lib/billing/plans.ts`):

| Plan | Monthly Price | Annual Price | Mailboxes | Daily Cap | Active Campaigns | Capabilities |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Lite** | **$9/mo** | $86/yr *(20% off)* | 1 Google Inbox | 50 emails/day | 1 Campaign | Sequencing, follow-ups, pre-flight checks |
| **Starter** | **$19/mo** | $182/yr *(20% off)* | 2 Google Inboxes | 250 emails/day | Unlimited | Automated warmup, inbox rotation, A/B testing, API |

### Free Beta Program (`FREE_BETA_ENABLED=true`):
- Allocates 25 public beta seats + 1 founder seat (26 total).
- Grants 180 days (6 months) of free access to the **Lite** tier.
- Strict 25 emails/day safe capacity limit for free beta users.
- Waitlisted users are gracefully tracked in the `beta_access` table when capacity is reached.

---

## 5. Technology Stack

- **Framework**: [Next.js 15.3+](https://nextjs.org/) (App Router, Server Actions, React Compiler)
- **UI Library**: [React 19](https://react.dev/)
- **Language**: [TypeScript 5.8+](https://www.typescriptlang.org/) (Strict Mode)
- **Styling**: Vanilla CSS with comprehensive Design System CSS Custom Properties (zero Tailwind runtime bloat)
- **Authentication**: Stateless Jose JWT (`jose`) with HTTP-only, secure, partitioned session cookies
- **Database**: PostgreSQL with `@supabase/supabase-js` and `pg` pooler, wrapped in custom resilience retry logic and circuit breakers (`lib/db.ts`)
- **Payments**: Razorpay Node SDK (`razorpay`) with server-side HMAC-SHA256 signature verification
- **Security**: Strict Content Security Policy (CSP) with per-request crypto nonces, CSRF protection, and error message sanitization
- **Dispatcher**: Cloudflare Workers (`cloudflare-worker/`) for decoupled background scheduling and email queues

---

## 6. Project Directory Map

```
outlivoSaaS/
├── app/                           # Next.js App Router (Pages & API Routes)
│   ├── globals.css                # Core 10-30-60 design system & component styles
│   ├── layout.tsx                 # Root layout with fonts, metadata, & consent providers
│   ├── page.tsx                   # Public landing page with Control Console preview
│   ├── dashboard/page.tsx         # Operational telemetry cockpit
│   ├── inboxes/page.tsx           # Google Workspace OAuth & inboxes management
│   ├── deliverability/page.tsx    # Deliverability metrics, DNS audit & suppressions
│   ├── campaigns/                 # Campaign builder wizard & campaign detail views
│   ├── templates/page.tsx         # Template composer & sequence library
│   ├── feature-center/page.tsx    # Warmup planner, automation, A/B tests & API
│   ├── pricing/page.tsx           # Pricing plans & feature comparison table
│   ├── payments/page.tsx          # Subscription & payment management
│   ├── history/page.tsx           # Dispatch history & send logs
│   ├── login/page.tsx             # Branded authentication screen
│   ├── signup/page.tsx            # Account registration with Turnstile CAPTCHA
│   ├── api/                       # REST API & webhook endpoints
│   └── (legal)/                   # Terms, Privacy, Gmail disclosure, DPA, Cookies
├── components/                    # Reusable React UI Components
│   ├── public-nav.tsx             # Public 3-zone desktop nav + mobile drawer
│   ├── app-nav.tsx                # Authenticated application navigation bar
│   ├── campaign-form.tsx          # 4-step campaign sequencing wizard
│   ├── deliverability-client.tsx  # Deliverability control room client
│   ├── smtp-form.tsx              # Google Workspace OAuth connector
│   ├── pricing-cards.tsx          # Plan selection & billing toggle component
│   ├── feature-center.tsx         # Advanced feature modules workspace
│   ├── template-manager.tsx       # Reusable template editor & sequence list
│   └── site-footer.tsx            # Production footer with compliance links
├── lib/                           # Core Business Logic & Infrastructure
│   ├── auth.ts                    # User authentication & session helpers
│   ├── db.ts                      # PostgreSQL pool with retry & circuit breaker
│   ├── plans.ts                   # Authoritative SaaS plan definitions & limits
│   ├── billing/                   # Razorpay provider, orders, & webhook handlers
│   ├── free-beta.ts               # Free beta seat capacity & verification
│   ├── google-oauth.ts            # Gmail API OAuth 2.0 integration
│   ├── outreach-playbooks.ts      # Tested campaign playbooks & templates
│   └── spam-words.ts              # Pre-flight spam trigger detection engine
├── cloudflare-worker/             # Cloudflare Dispatcher Worker
├── scripts/                       # Database verification, tests, and security audits
└── supabase/                      # Database migrations and configuration
```

---

## 7. Environment Variables Reference

Create a `.env` file in the root directory based on the following template:

```env
# ==============================================================================
# REQUIRED APPLICATION CONFIGURATION
# ==============================================================================
NODE_ENV=development
APP_URL=http://localhost:3000
DATABASE_URL=postgresql://user:password@aws-0-region.pooler.supabase.com:6543/postgres?pgbouncer=true
JWT_SECRET=your-secure-random-jwt-secret-min-32-chars
ENCRYPTION_KEY=your-32-character-hex-encryption-key
ADMIN_EMAILS=founder@yourdomain.com
LEGAL_SUPPORT_EMAIL=legal@yourdomain.com

# ==============================================================================
# GOOGLE WORKSPACE OAUTH (GMAIL API)
# ==============================================================================
GOOGLE_CLIENT_ID=your-google-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-google-client-secret
GOOGLE_REDIRECT_URI=http://localhost:3000/api/auth/oauth/google/callback

# ==============================================================================
# BILLING & PAYMENTS (OPTIONAL / CONDITIONAL)
# Required only if PAYMENTS_ENABLED=true
# ==============================================================================
PAYMENTS_ENABLED=false
RAZORPAY_KEY_ID=rzp_test_yourkeyid
RAZORPAY_KEY_SECRET=yourrazorpaysecret
RAZORPAY_WEBHOOK_SECRET=yourrazorpaywebhooksecret

# ==============================================================================
# FREE BETA PROGRAM
# ==============================================================================
FREE_BETA_ENABLED=true
FREE_BETA_MAX_PUBLIC_SEATS=25

# ==============================================================================
# SECURITY & CAPTCHA
# ==============================================================================
NEXT_PUBLIC_TURNSTILE_SITE_KEY=your-turnstile-site-key
TURNSTILE_SECRET_KEY=your-turnstile-secret-key
```

---

## 8. Local Development Quickstart

### Prerequisites
- Node.js 20.x or 22.x
- npm 10.x or higher

### Installation & Run

```bash
# 1. Clone repository
git clone https://github.com/your-org/pacereach.git
cd pacereach

# 2. Install dependencies
npm ci

# 3. Verify types and linting
npm run validate

# 4. Start Next.js development server (with Turbopack)
npm run dev

# 5. Open in browser
open http://localhost:3000
```

---

## 9. Available NPM Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts Next.js development server with Turbopack |
| `npm run build` | Compiles optimized production bundle (`NODE_ENV=production`) |
| `npm run start` | Runs the compiled Next.js production server |
| `npm run typecheck` | Validates TypeScript types across the entire project (`tsc --noEmit`) |
| `npm run lint` | Runs ESLint validation across all components and libraries |
| `npm run validate` | Runs both `lint` and `typecheck` in sequence |
| `npm run test:billing` | Runs unit tests for billing providers, plans, and signatures (44 tests) |
| `npm run test:security`| Runs security checks for tokens, guardrails, and CSP headers |
| `npm run test:error-handling` | Validates error sanitization, trace headers, and circuit breakers |
| `npm run test:db` | Validates PostgreSQL pool resilience, retry logic, and transactions |
| `npm run build:verify` | Executes lint, typecheck, and production Next.js build |
| `npm run validate:env` | Verifies production environment variables against security policies |
| `npm run check:db` | Tests PostgreSQL connection string connectivity (`SELECT 1`) |
| `npm run rotate:secrets` | Generates secure cryptographic hex keys for `.env` setup |
| `npm run audit:deps` | Checks production dependencies for security vulnerabilities |

---

## 10. Security, Privacy & Compliance

- **Google API Limited Use Disclosure**: PaceReach's use and transfer to any other app of information received from Google APIs adheres to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.
- **CAN-SPAM & Anti-Spam Compliance**: All campaigns require an opt-out mechanism (`{{unsubscribe_url}}`), physical business address, and automated bounce suppression.
- **Dynamic Content Security Policy (CSP)**: Generated dynamically in middleware with cryptographic nonces per request.
- **Data Protection**: AES-256-GCM encryption for stored OAuth refresh tokens and credentials.

---


---

## 11. Technical Handover Documentation Suite

PaceReach includes an exhaustive suite of 14 technical handover and architectural documents designed to enable a technically competent engineering team to understand, deploy, and maintain the software independently:

| Category | Document | Scope & Functional Purpose |
| :--- | :--- | :--- |
| **Setup & Quickstart** | [Buyer Deployment & Setup Guide](BUYER-SETUP.md) | Rapid onboarding, local installation, and core service keys. |
| **System Architecture** | [Architecture Documentation](docs/ARCHITECTURE.md) | Subsystems topology, edge gateway, worker coordination, and data flows. |
| **Database & Schema** | [Database Schema Guide](docs/DATABASE_SCHEMA.md) | Tables, ERD, 48 migrations, triggers, and clean bootstrap process. |
| **Business Logic** | [Business Logic Specification](docs/BUSINESS_LOGIC.md) | Campaign state machine, 40-50s pacing, warmup, and reply halt. |
| **API Reference** | [REST API Reference](docs/API_REFERENCE.md) | Catalog of all endpoints, authentication, request/response schemas. |
| **Environment Variables**| [Environment Variables Reference](docs/ENVIRONMENT_VARIABLES.md) | Variable scopes, generation methods, and safe defaults. |
| **Production Deployment**| [Production Deployment Guide](docs/DEPLOYMENT_GUIDE.md) | Vercel, Supabase, Google Cloud Console, and Razorpay setup. |
| **Integrations** | [Third-Party Integrations Guide](docs/THIRD_PARTY_INTEGRATIONS.md) | Google Workspace OAuth, Gmail REST API, Turnstile, and Supabase. |
| **Security Architecture**| [Security Architecture & Controls](docs/SECURITY_ARCHITECTURE.md) | Strict CSP nonces, AES-256-GCM encryption, HMAC signing, RLS. |
| **Customization** | [Configuration & Customization Guide](docs/CONFIGURATION_GUIDE.md) | White-labeling, brand colors, plan limits, and pricing changes. |
| **Operations Runbook** | [Operations & Maintenance Runbook](docs/OPERATIONS_MAINTENANCE.md) | Daily/weekly tasks, worker diagnostics, stuck job recovery. |
| **Troubleshooting**     | [Troubleshooting Guide](docs/TROUBLESHOOTING_GUIDE.md) | Diagnostic runbooks for DB pool, OAuth, webhooks, and worker dispatch. |
| **Pricing & Plans**     | [Pricing & Plan Configuration Guide](docs/PRICING_PLAN_GUIDE.md) | Plan catalog matrix, daily cap policies, and promo code engine. |
| **Known Limitations** | [Known Limitations & Assumptions](docs/KNOWN_LIMITATIONS.md) | Google API quotas, serverless connection pooling requirements. |
| **Codebase Map** | [Codebase Map & Subsystems Guide](docs/CODEBASE_MAP.md) | Annotated directory tree and entry points. |
| **Asset Transfer** | [Handover & Asset Transfer Notes](docs/HANDOVER_TRANSFER_NOTES.md) | Legal/commercial boundaries, inclusions vs seller-retained assets. |

*© 2026 PaceReach. All rights reserved.*
