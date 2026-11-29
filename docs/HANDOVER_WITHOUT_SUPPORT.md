# Handover Without Support

## 1. Terms of Technical Handover

This transfer is an **as-is, exclusive source-code and associated IP/asset transfer**.

- **Included:** Source code, database migrations, worker source, automated test scripts, and technical documentation in this repository.
- **Not Included:**
  - Ongoing maintenance, bug fixes, or feature development.
  - Production deployment, infrastructure provisioning, or DNS/SPF/DKIM/DMARC configuration.
  - Google OAuth app verification or Razorpay merchant onboarding.
  - Post-sale technical support, SLA, or training.

## 2. Buyer First-Day Checklist

1. Review `docs/BUYER_TECHNICAL_DUE_DILIGENCE.md` and `docs/KNOWN_IP_GAPS.md` (with legal counsel if required).
2. Run `npm ci && npm run validate && npm run test:all && npm run build` locally to confirm baseline integrity.
3. Run `npm run audit:deps` in a networked environment to check for upstream npm advisories.
4. Follow `docs/INFRASTRUCTURE_AND_DEPLOYMENT_GUIDE.md` and `docs/ENVIRONMENT_VARIABLE_REFERENCE.md` to provision Supabase, Vercel, Cloudflare Worker, Turnstile, Google OAuth, and Razorpay under buyer-owned accounts.
