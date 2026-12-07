# Contributing to PeaceReach

Thank you for your interest in contributing to **PeaceReach** (PaceReach)! Whether you are fixing a bug, improving documentation, hardening security, or proposing a new feature, your contributions are welcome.

---

## 1. Getting Started

### Prerequisites
- **Node.js** 20.x or 22.x LTS
- **npm** 10.x or higher
- **Git** and **OpenSSL**

### Local Setup

```bash
git clone https://github.com/PRADU48/PeaceReach.git
cd PeaceReach
npm ci
cd cloudflare-worker && npm ci && cd ..
cp .env.example .env
```

For full self-hosting and environment variable details, see [SELF-HOSTING.md](SELF-HOSTING.md) and [docs/ENVIRONMENT_VARIABLES.md](docs/ENVIRONMENT_VARIABLES.md).

---

## 2. Development Workflow

1. **Fork & Branch**: Create a feature or fix branch from `main`:
   ```bash
   git checkout -b fix/your-change-summary
   ```
2. **Code Style & Architecture**:
   - Follow TypeScript `strict` mode and Next.js 15 / React 19 conventions.
   - Keep database mutations, billing state transitions, and auth/RBAC checks server-side and fail-closed.
   - Do not commit secrets, `.env` files, or local credential artifacts.
3. **Verify Before Opening a PR**:
   Run the validation and test suites locally:
   ```bash
   npm run validate
   npm run test:billing
   npm run test:security
   npm run test:error-handling
   npm run test:db
   npm run test:hardening
   npm run test:buyer-readiness
   npm run test:phase1
   npm run test:queue-billing
   npm run test:security-hardening
   npm run test:worker
   ```
   Or run `npm run test:all` and `npm run build:verify` to check the full suite and production build.

---

## 3. Pull Request Guidelines

- Keep PRs focused on a single concern (bug fix, feature, or documentation update).
- Include a clear description of **what** changed, **why**, and **how it was tested**.
- Update relevant documentation in `docs/` or `README.md` if you change configuration, API routes, database schema, or environment variables.
- If your change touches security controls (CSP, auth, encryption, SSRF, webhooks, or RLS), explain the threat model and verification steps in the PR description.

---

## 4. Reporting Bugs & Requesting Features

- Open a GitHub Issue with reproduction steps, expected vs. actual behavior, and environment details (Node version, OS, deployment target).
- For security vulnerabilities, **do not** open a public issue — follow [SECURITY.md](SECURITY.md) instead.

---

## 5. License

By contributing to PeaceReach, you agree that your contributions will be licensed under the [MIT License](LICENSE).
