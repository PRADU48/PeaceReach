# PaceReach - Core Business Logic & Domain Rules

This document details the critical business rules, domain workflows, state machines, deliverability algorithms, and subscription quota rules implemented in the PaceReach codebase.

---

## 1. Campaign Lifecycle & State Machine

Every outreach sequence follows a strict lifecycle managed by `lib/campaign-queue.ts`:

```
           +-----------+
           |   DRAFT   | <----+ (Created / Edited)
           +-----+-----+      |
                 |            |
                 | Launch     |
                 v            |
           +-----------+      |
+--------> |  RUNNING  +------+
|          +-----+-----+
|                |
| Resume         | Pause / Quota Limit / Mailbox Error
|                v
|          +-----------+
+----------+  PAUSED   |
           +-----+-----+
                 |
                 | All contacts completed
                 v
           +-----------+
           | COMPLETED |
           +-----------+
```

### State Definitions & Guards:
- **DRAFT**: Campaign configuration, template copywriting, and contact lists can be modified freely. No jobs are dispatched.
- **RUNNING**: Sequence is actively eligible for dispatch leases. Jobs are locked and leased by the Cloudflare Worker schedule. Contact additions during runtime trigger incremental job generation.
- **PAUSED**: Can be paused manually by the user or automatically triggered if the connected Google OAuth token becomes invalid or the user reaches their daily plan quota.
- **COMPLETED**: Automatically entered when all contacts in the campaign reach a terminal state (`SENT`, `REPLIED`, `BOUNCED`, or `UNSUBSCRIBED`) and no pending `EmailJob` records remain.

---

## 2. Pacing, Jitter & Deliverability Protection

PaceReach enforces sending discipline to preserve sender reputation and protect Google Workspace domains:

### 2.1 Randomized Pacing Interval (40–50s Jitter)
- In standard cold outreach platforms, emails sent with rigid timestamps (e.g. exactly every 60s) trigger Google Workspace heuristic flags for automated bots.
- PaceReach injects randomized Gaussian jitter between successive sends from the same mailbox:
  ```typescript
  const baseDelaySeconds = 45;
  const jitterOffset = (Math.random() * 10) - 5; // -5s to +5s
  const effectiveDelay = Math.round(baseDelaySeconds + jitterOffset); // 40s to 50s
  ```

### 2.2 Timezone & Sending Window Enforcement
- Senders configure permitted active hours (e.g., 09:00 to 17:00 in the recipient or sender timezone) and permitted business days (Monday through Friday).
- The queue dispatcher skips contacts whose current local time falls outside the permitted window, setting `sendAt` to the next eligible window start.

---

## 3. Four-Stage Mailbox Warmup Architecture

Implemented in `lib/warmup-guidance.ts` and `lib/campaign-runtime.ts`, newly connected mailboxes undergo systematic warmup to build IP and domain reputation before high-volume dispatch:

| Stage | Name | Target Daily Volume | Minimum Duration | Transition Criteria |
| :--- | :--- | :--- | :--- | :--- |
| **Stage 1** | *Inbox Warming* | Up to 40 emails / day | Days 1–3 | Initial mailbox warmup period to establish valid sending cadence. |
| **Stage 2** | *Early Ramp* | Up to 75 emails / day | Days 4–7 | Gradual volume ramp with monitoring for early bounce spikes. |
| **Stage 3** | *Reputation Building*| Up to 125 emails / day | Week 2 (Days 8–14) | Domain reputation stabilization with active reply handling. |
| **Stage 4** | *Steady Volume* | Full Plan Capacity (250/day on Starter) | Week 3+ (Ongoing) | Mailbox reaches mature status; subject to standard plan quota rules. |

---

## 4. Multi-Touch Follow-Up & Reply Halt Automation

Managed in `lib/campaign-queue.ts` and `app/api/webhooks/emails/route.ts`:

### 4.1 Sequence Step Progression
1. **Initial Email (Step 1)**: Dispatched immediately upon campaign activation or scheduled start.
2. **Follow-Up Scheduling**: Upon successful dispatch of Step $N$, the system queries the campaign definition for Step $N+1$.
3. If Step $N+1$ exists:
   - Evaluates `delayDays` (e.g., 3 days).
   - Generates an `EmailJob` scheduled for `NOW() + delayDays` with status `QUEUED`.
   - Links the job to the same conversation thread (`In-Reply-To` and `References` headers) to preserve single-thread view in the recipient inbox.

### 4.2 Instant Reply-Halt Behavior
- If a prospect replies at any point in the sequence, the prospect must never receive subsequent automated follow-ups.
- Detection is handled via inbound webhooks or Gmail API thread synchronization.
- When an inbound reply is detected:
  ```typescript
  // Atomic reply handling
  await db.transaction(async (tx) => {
    await tx.update(contacts)
      .set({ status: 'REPLIED' })
      .where(eq(contacts.id, contactId));

    await tx.update(emailJobs)
      .set({ status: 'CANCELLED', lastError: 'Halted: Recipient replied' })
      .where(and(
        eq(emailJobs.contactId, contactId),
        eq(emailJobs.status, 'QUEUED')
      ));
  });
  ```

---

## 5. Subscription Tiers & Quota Enforcement

Implemented in `lib/billing/policy.ts` and `lib/plans.ts`:

| Feature / Limit | Lite Plan | Starter Plan |
| :--- | :--- | :--- |
| **Monthly Pricing** | $9 / month | $19 / month |
| **Annual Pricing** | $90 / year (billed annually) | $190 / year (billed annually) |
| **Connected Google Mailboxes** | Exactly 1 | Exactly 2 |
| **Daily Email Quota** | 50 emails / day | 250 emails / day |
| **Active Campaigns** | 1 active campaign | Unlimited campaigns |
| **Warmup System** | Basic 2-stage | Full 4-stage automated warmup |
| **Inbox Rotation** | Single sender | Smart round-robin rotation |
| **A/B Sequence Testing** | Not included | Included (subject line variants) |

### Fail-Closed Entitlement Resolution:
- If a subscription enters `PAST_DUE`, `CANCELLED`, or `EXPIRED`, the daily quota immediately drops to 0 (`resolveBillingEntitlement` returns `entitled: false, dailyQuota: 0`).
- If a cancellation is requested with period-end retention (`cancelAtPeriodEnd: true`), entitlement remains active until `cancelEffectiveAt` is reached.
