# Third-Party Dependencies

## 1. Runtime Dependencies (`package.json`)

| Package | Version | License | Purpose |
|---|---|---|---|
| `next` | `^15.3.1` | MIT | Web framework (App Router + API routes) |
| `react` / `react-dom` | `^19.1.0` | MIT | UI rendering |
| `@supabase/supabase-js` | `^2.105.3` | MIT | Supabase client (Gmail OAuth & PostgREST) |
| `@supabase/ssr` | `^0.10.2` | MIT | Cookie-based PKCE OAuth helpers |
| `pg` | `^8.20.0` | MIT | PostgreSQL connection pool |
| `drizzle-orm` | `^0.45.2` | Apache-2.0 | Schema definitions (`lib/db.ts`) |
| `nodemailer` | `^10.0.1` | MIT-0 | Custom SMTP transport |
| `jsonwebtoken` / `jose` | `^9.0.2` / `^6.2.3` | MIT | JWT signing (Node) and verification (Edge) |
| `bcryptjs` | `^2.4.3` | MIT | Password hashing |
| `zod` | `^3.25.6` | MIT | Request & env schema validation |
| `radix-ui` | `^1.4.3` | MIT | Accessible UI primitives |
| `chart.js` / `react-chartjs-2` | `^4.5.1` / `^5.3.1` | MIT | Analytics charts |
| `clsx` / `tailwind-merge` / `class-variance-authority` / `tw-animate-css` / `@tailwindcss/postcss` / `autoprefixer` | See `package.json` | MIT / Apache-2.0 | Styling & Tailwind CSS v4 |

## 2. Cloudflare Worker (`cloudflare-worker/package.json`)

- `@cloudflare/workers-types` (`^4.20241230.0`, `MIT OR Apache-2.0`)
- `typescript` (`^5.7.0`, `Apache-2.0`)
- `wrangler` (`^3.100.0`, `MIT OR Apache-2.0`)

## 3. External APIs & Services

- **Razorpay REST API** (billing/subscriptions — proprietary service, buyer account required)
- **Google Gmail API & OAuth 2.0** (inbox sending — proprietary service, Google verification required for production)
- **Supabase** (PostgreSQL + Auth — buyer project required)
- **Cloudflare Workers & Turnstile** (dispatch cron + bot protection — buyer account required)
