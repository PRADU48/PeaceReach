import fs from "node:fs/promises";
import path from "node:path";
import bcrypt from "bcryptjs";
import { encryptValue } from "@/lib/crypto";
import { isDemoLocalAuthEnabled, isDemoModeEnabled } from "@/lib/demo-config";
import { LEGAL_ACCEPTANCE_VERSION } from "@/lib/legal";

export const DEMO_USER_ID = "demo-local-user-001";

function hoursAgoIso(hours: number): string {
  return new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
}

function daysFromNowIso(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

export async function seedLocalDemoEnvironment(): Promise<{
  storePath: string;
  stateDir: string;
  demoEmail: string;
}> {
  if (!isDemoModeEnabled() || !isDemoLocalAuthEnabled()) {
    throw new Error("seedLocalDemoEnvironment requires DEMO_MODE=true and DEMO_LOCAL_AUTH=true");
  }

  const demoEmail = (process.env.DEMO_LOGIN_EMAIL || "developer.pradh@gmail.com").trim().toLowerCase();
  const demoPassword = process.env.DEMO_LOGIN_PASSWORD?.trim();
  if (!demoPassword || demoPassword.length < 12) {
    throw new Error("DEMO_LOGIN_PASSWORD must be configured (min 12 chars) in .env.demo.local");
  }

  const storePath = path.resolve(
    process.cwd(),
    process.env.PACEREACH_LOCAL_STORE_PATH || ".pacereach-demo-store.json"
  );
  const stateDir = path.resolve(
    process.cwd(),
    process.env.PACEREACH_LOCAL_STATE_DIR || ".pacereach-demo-state"
  );

  await fs.mkdir(path.dirname(storePath), { recursive: true });
  await fs.mkdir(stateDir, { recursive: true });

  const passwordHash = bcrypt.hashSync(demoPassword, 10);
  const smtpHost = process.env.DEMO_SMTP_HOST || "smtp.gmail.com";
  const smtpPort = Number(process.env.DEMO_SMTP_PORT || "587");
  const smtpUsername = process.env.DEMO_SMTP_USERNAME || demoEmail;
  const smtpFromEmail = process.env.DEMO_SMTP_FROM_EMAIL || demoEmail;
  const rawSmtpPassword =
    process.env.DEMO_SMTP_PASSWORD &&
    process.env.DEMO_SMTP_PASSWORD !== "OWNER_WILL_ENTER_NEW_GMAIL_APP_PASSWORD_LOCALLY"
      ? process.env.DEMO_SMTP_PASSWORD
      : "demo-smtp-placeholder-not-for-live-send";

  const storePayload = {
    users: [
      {
        id: DEMO_USER_ID,
        email: demoEmail,
        passwordHash,
        currentPlanId: "starter",
        subscriptionStatus: "ACTIVE",
        subscriptionExpiresAt: "2099-12-31T00:00:00.000Z",
        legalAcceptanceState: "accepted",
        termsAcceptedAt: hoursAgoIso(240),
        privacyAcceptedAt: hoursAgoIso(240),
        legalVersion: LEGAL_ACCEPTANCE_VERSION,
        trialActive: false,
        trialStartedAt: null,
        promoCodeUsed: null,
        promoCodeUsedAt: null,
        createdAt: hoursAgoIso(240)
      }
    ],
    templates: [
      {
        id: "demo-tpl-001",
        userId: DEMO_USER_ID,
        name: "SaaS Founder Intro",
        subject: "Quick question about {{company}}'s outbound deliverability",
        message:
          "Hi {{name}},\n\nNoticed {{company}} recently expanded your growth team. We help B2B teams keep cold outreach in the primary inbox with automated warmup and per-inbox pacing.\n\nOpen to a 10-minute walkthrough next week?\n\nBest,\nPeaceReach Demo",
        isDefault: false,
        createdAt: hoursAgoIso(200),
        updatedAt: hoursAgoIso(48)
      },
      {
        id: "demo-tpl-002",
        userId: DEMO_USER_ID,
        name: "Follow-Up Value Nudge",
        subject: "Re: Quick question about {{company}}'s outbound deliverability",
        message:
          "Hi {{name}},\n\nBumping this briefly in case it got buried. Happy to share a 2-minute deliverability checklist tailored to {{company}}'s sending domain.\n\nBest,\nPeaceReach Demo",
        isDefault: false,
        createdAt: hoursAgoIso(180),
        updatedAt: hoursAgoIso(36)
      },
      {
        id: "demo-tpl-003",
        userId: DEMO_USER_ID,
        name: "Agency Partner Outreach",
        subject: "Multi-inbox campaign pacing for {{company}} clients",
        message:
          "Hi {{name}},\n\nAgencies running outbound for multiple clients use PeaceReach to isolate sender reputation and automate follow-up sequences.\n\nWould love to share how teams structure their warmup lanes.\n\nBest,\nPeaceReach Demo",
        isDefault: false,
        createdAt: hoursAgoIso(140),
        updatedAt: hoursAgoIso(24)
      }
    ],
    campaigns: [
      {
        id: "demo-camp-001",
        userId: DEMO_USER_ID,
        name: "Q4 SaaS Founders — North America",
        subject: "Quick question about {{company}}'s outbound deliverability",
        message:
          "Hi {{name}},\n\nNoticed {{company}} is scaling outbound this quarter. We help teams protect domain reputation with smart throttling and warmup.\n\nOpen to a quick chat?\n\nBest,\nPeaceReach Demo",
        status: "COMPLETED",
        scheduledAt: null,
        createdAt: hoursAgoIso(120),
        updatedAt: hoursAgoIso(12)
      },
      {
        id: "demo-camp-002",
        userId: DEMO_USER_ID,
        name: "Agency Partners — Inbound Ops",
        subject: "Multi-inbox campaign pacing for {{company}}",
        message:
          "Hi {{name}},\n\nSharing a quick note on how agencies manage multi-inbox rotation and suppression lists in one workspace.\n\nWorth a quick look?\n\nBest,\nPeaceReach Demo",
        status: "RUNNING",
        scheduledAt: null,
        createdAt: hoursAgoIso(48),
        updatedAt: hoursAgoIso(2)
      },
      {
        id: "demo-camp-003",
        userId: DEMO_USER_ID,
        name: "Product Leaders — Deliverability Audit",
        subject: "Domain health & SPF/DKIM check for {{company}}",
        message:
          "Hi {{name}},\n\nWe put together a lightweight pre-launch deliverability checklist for product-led teams.\n\nHappy to send it over.\n\nBest,\nPeaceReach Demo",
        status: "SCHEDULED",
        scheduledAt: daysFromNowIso(2),
        createdAt: hoursAgoIso(24),
        updatedAt: hoursAgoIso(6)
      },
      {
        id: "demo-camp-004",
        userId: DEMO_USER_ID,
        name: "Enterprise Ops — Follow-Up Sequence",
        subject: "Reducing bounce risk on {{company}} outbound",
        message:
          "Hi {{name}},\n\nDrafting a focused sequence on suppression hygiene and bounce-threshold guardrails.\n\nBest,\nPeaceReach Demo",
        status: "DRAFT",
        scheduledAt: null,
        createdAt: hoursAgoIso(10),
        updatedAt: hoursAgoIso(4)
      }
    ],
    recipients: [
      { id: "demo-rec-001", campaignId: "demo-camp-001", email: "alex.rivera@acme-demo.test", name: "Alex Rivera", company: "Acme Demo", status: "SENT", createdAt: hoursAgoIso(120) },
      { id: "demo-rec-002", campaignId: "demo-camp-001", email: "priya.nair@northstar-labs.test", name: "Priya Nair", company: "Northstar Labs", status: "SENT", createdAt: hoursAgoIso(120) },
      { id: "demo-rec-003", campaignId: "demo-camp-001", email: "marcus.chen@cobalt-ops.test", name: "Marcus Chen", company: "Cobalt Ops", status: "SENT", createdAt: hoursAgoIso(120) },
      { id: "demo-rec-004", campaignId: "demo-camp-001", email: "elena.rostova@veridian-hq.test", name: "Elena Rostova", company: "Veridian HQ", status: "SENT", createdAt: hoursAgoIso(120) },
      { id: "demo-rec-005", campaignId: "demo-camp-001", email: "david.kim@harborline.test", name: "David Kim", company: "Harborline", status: "SENT", createdAt: hoursAgoIso(120) },
      { id: "demo-rec-006", campaignId: "demo-camp-001", email: "sofia.mendez@brightpath.test", name: "Sofia Mendez", company: "Brightpath", status: "FAILED", createdAt: hoursAgoIso(120) },
      { id: "demo-rec-007", campaignId: "demo-camp-002", email: "liam.oconnor@summit-agency.test", name: "Liam O'Connor", company: "Summit Agency", status: "SENT", createdAt: hoursAgoIso(48) },
      { id: "demo-rec-008", campaignId: "demo-camp-002", email: "hana.sato@kestrel-media.test", name: "Hana Sato", company: "Kestrel Media", status: "SENT", createdAt: hoursAgoIso(48) },
      { id: "demo-rec-009", campaignId: "demo-camp-002", email: "noah.patel@crestview-digital.test", name: "Noah Patel", company: "Crestview Digital", status: "SENT", createdAt: hoursAgoIso(48) },
      { id: "demo-rec-010", campaignId: "demo-camp-002", email: "claire.dubois@lumen-partners.test", name: "Claire Dubois", company: "Lumen Partners", status: "PENDING", createdAt: hoursAgoIso(48) },
      { id: "demo-rec-011", campaignId: "demo-camp-002", email: "omar.farooq@atlas-growth.test", name: "Omar Farooq", company: "Atlas Growth", status: "PENDING", createdAt: hoursAgoIso(48) },
      { id: "demo-rec-012", campaignId: "demo-camp-003", email: "maya.lin@fieldwork-app.test", name: "Maya Lin", company: "Fieldwork App", status: "PENDING", createdAt: hoursAgoIso(24) },
      { id: "demo-rec-013", campaignId: "demo-camp-003", email: "lucas.meyer@signalcraft.test", name: "Lucas Meyer", company: "SignalCraft", status: "PENDING", createdAt: hoursAgoIso(24) },
      { id: "demo-rec-014", campaignId: "demo-camp-004", email: "nina.kapoor@meridian-cloud.test", name: "Nina Kapoor", company: "Meridian Cloud", status: "PENDING", createdAt: hoursAgoIso(10) }
    ],
    followUps: [
      {
        id: "demo-fu-001",
        campaignId: "demo-camp-001",
        step: 2,
        delayDays: 3,
        subject: "Re: Quick question about {{company}}'s outbound deliverability",
        message: "Hi {{name}},\n\nWanted to surface this once more in case your team is reviewing Q4 outbound tooling.\n\nBest,\nPeaceReach Demo"
      },
      {
        id: "demo-fu-002",
        campaignId: "demo-camp-002",
        step: 2,
        delayDays: 2,
        subject: "Re: Multi-inbox campaign pacing for {{company}}",
        message: "Hi {{name}},\n\nHappy to share a short Loom showing how inbox rotation works.\n\nBest,\nPeaceReach Demo"
      }
    ],
    smtpAccounts: [
      {
        id: "demo-smtp-001",
        userId: DEMO_USER_ID,
        host: smtpHost,
        port: smtpPort,
        username: smtpUsername,
        encryptedPassword: encryptValue(rawSmtpPassword),
        fromEmail: smtpFromEmail,
        secure: smtpPort === 465,
        createdAt: hoursAgoIso(220),
        updatedAt: hoursAgoIso(2)
      },
      {
        id: "demo-smtp-002",
        userId: DEMO_USER_ID,
        host: "smtp.demo-mail.test",
        port: 587,
        username: "outreach-demo@peacereach-demo.test",
        encryptedPassword: encryptValue("demo-secondary-placeholder"),
        fromEmail: "outreach-demo@peacereach-demo.test",
        secure: false,
        createdAt: hoursAgoIso(160),
        updatedAt: hoursAgoIso(12)
      }
    ],
    paymentSessions: [],
    payments: [
      {
        id: "demo-pay-001",
        userId: DEMO_USER_ID,
        razorpayOrderId: "order_demo_001",
        razorpayPaymentId: "pay_demo_001",
        planId: "starter",
        razorpaySignature: null,
        amount: 2900,
        currency: "USD",
        status: "CAPTURED",
        method: "card",
        notes: JSON.stringify({ demo: true, planId: "starter" }),
        error: null,
        createdAt: hoursAgoIso(230),
        updatedAt: hoursAgoIso(230)
      }
    ],
    emailJobs: [
      { id: "demo-job-001", userId: DEMO_USER_ID, campaignId: "demo-camp-001", recipientId: "demo-rec-001", step: 1, subjectSnapshot: "Quick question about Acme Demo's outbound deliverability", messageSnapshot: "Synthetic demo snapshot", sendAt: hoursAgoIso(96), status: "SENT", attempts: 1, sentAt: hoursAgoIso(96), providerId: "demo-msg-001", error: null, createdAt: hoursAgoIso(100), updatedAt: hoursAgoIso(96) },
      { id: "demo-job-002", userId: DEMO_USER_ID, campaignId: "demo-camp-001", recipientId: "demo-rec-002", step: 1, subjectSnapshot: "Quick question about Northstar Labs's outbound deliverability", messageSnapshot: "Synthetic demo snapshot", sendAt: hoursAgoIso(95), status: "SENT", attempts: 1, sentAt: hoursAgoIso(95), providerId: "demo-msg-002", error: null, createdAt: hoursAgoIso(100), updatedAt: hoursAgoIso(95) },
      { id: "demo-job-003", userId: DEMO_USER_ID, campaignId: "demo-camp-001", recipientId: "demo-rec-003", step: 1, subjectSnapshot: "Quick question about Cobalt Ops's outbound deliverability", messageSnapshot: "Synthetic demo snapshot", sendAt: hoursAgoIso(94), status: "SENT", attempts: 1, sentAt: hoursAgoIso(94), providerId: "demo-msg-003", error: null, createdAt: hoursAgoIso(100), updatedAt: hoursAgoIso(94) },
      { id: "demo-job-004", userId: DEMO_USER_ID, campaignId: "demo-camp-001", recipientId: "demo-rec-004", step: 1, subjectSnapshot: "Quick question about Veridian HQ's outbound deliverability", messageSnapshot: "Synthetic demo snapshot", sendAt: hoursAgoIso(93), status: "SENT", attempts: 1, sentAt: hoursAgoIso(93), providerId: "demo-msg-004", error: null, createdAt: hoursAgoIso(100), updatedAt: hoursAgoIso(93) },
      { id: "demo-job-005", userId: DEMO_USER_ID, campaignId: "demo-camp-001", recipientId: "demo-rec-005", step: 1, subjectSnapshot: "Quick question about Harborline's outbound deliverability", messageSnapshot: "Synthetic demo snapshot", sendAt: hoursAgoIso(92), status: "SENT", attempts: 1, sentAt: hoursAgoIso(92), providerId: "demo-msg-005", error: null, createdAt: hoursAgoIso(100), updatedAt: hoursAgoIso(92) },
      { id: "demo-job-006", userId: DEMO_USER_ID, campaignId: "demo-camp-001", recipientId: "demo-rec-006", step: 1, subjectSnapshot: "Quick question about Brightpath's outbound deliverability", messageSnapshot: "Synthetic demo snapshot", sendAt: hoursAgoIso(91), status: "FAILED", attempts: 2, sentAt: null, providerId: null, error: "550 5.1.1 Synthetic demo bounce", createdAt: hoursAgoIso(100), updatedAt: hoursAgoIso(91) },
      { id: "demo-job-007", userId: DEMO_USER_ID, campaignId: "demo-camp-002", recipientId: "demo-rec-007", step: 1, subjectSnapshot: "Multi-inbox campaign pacing for Summit Agency", messageSnapshot: "Synthetic demo snapshot", sendAt: hoursAgoIso(18), status: "SENT", attempts: 1, sentAt: hoursAgoIso(18), providerId: "demo-msg-007", error: null, createdAt: hoursAgoIso(24), updatedAt: hoursAgoIso(18) },
      { id: "demo-job-008", userId: DEMO_USER_ID, campaignId: "demo-camp-002", recipientId: "demo-rec-008", step: 1, subjectSnapshot: "Multi-inbox campaign pacing for Kestrel Media", messageSnapshot: "Synthetic demo snapshot", sendAt: hoursAgoIso(16), status: "SENT", attempts: 1, sentAt: hoursAgoIso(16), providerId: "demo-msg-008", error: null, createdAt: hoursAgoIso(24), updatedAt: hoursAgoIso(16) },
      { id: "demo-job-009", userId: DEMO_USER_ID, campaignId: "demo-camp-002", recipientId: "demo-rec-009", step: 1, subjectSnapshot: "Multi-inbox campaign pacing for Crestview Digital", messageSnapshot: "Synthetic demo snapshot", sendAt: hoursAgoIso(14), status: "SENT", attempts: 1, sentAt: hoursAgoIso(14), providerId: "demo-msg-009", error: null, createdAt: hoursAgoIso(24), updatedAt: hoursAgoIso(14) },
      { id: "demo-job-010", userId: DEMO_USER_ID, campaignId: "demo-camp-002", recipientId: "demo-rec-010", step: 1, subjectSnapshot: "Multi-inbox campaign pacing for Lumen Partners", messageSnapshot: "Synthetic demo snapshot", sendAt: daysFromNowIso(1), status: "PENDING", attempts: 0, sentAt: null, providerId: null, error: null, createdAt: hoursAgoIso(24), updatedAt: hoursAgoIso(24) },
      { id: "demo-job-011", userId: DEMO_USER_ID, campaignId: "demo-camp-002", recipientId: "demo-rec-011", step: 1, subjectSnapshot: "Multi-inbox campaign pacing for Atlas Growth", messageSnapshot: "Synthetic demo snapshot", sendAt: daysFromNowIso(1), status: "PENDING", attempts: 0, sentAt: null, providerId: null, error: null, createdAt: hoursAgoIso(24), updatedAt: hoursAgoIso(24) }
    ],
    emailLogs: [
      { id: "demo-log-001", userId: DEMO_USER_ID, campaignId: "demo-camp-001", recipientId: "demo-rec-001", step: 1, toEmail: "alex.rivera@acme-demo.test", subject: "Quick question about Acme Demo's outbound deliverability", createdAt: hoursAgoIso(96), status: "SENT", providerId: "demo-msg-001", error: null },
      { id: "demo-log-002", userId: DEMO_USER_ID, campaignId: "demo-camp-001", recipientId: "demo-rec-002", step: 1, toEmail: "priya.nair@northstar-labs.test", subject: "Quick question about Northstar Labs's outbound deliverability", createdAt: hoursAgoIso(95), status: "SENT", providerId: "demo-msg-002", error: null },
      { id: "demo-log-003", userId: DEMO_USER_ID, campaignId: "demo-camp-001", recipientId: "demo-rec-003", step: 1, toEmail: "marcus.chen@cobalt-ops.test", subject: "Quick question about Cobalt Ops's outbound deliverability", createdAt: hoursAgoIso(94), status: "SENT", providerId: "demo-msg-003", error: null },
      { id: "demo-log-004", userId: DEMO_USER_ID, campaignId: "demo-camp-001", recipientId: "demo-rec-004", step: 1, toEmail: "elena.rostova@veridian-hq.test", subject: "Quick question about Veridian HQ's outbound deliverability", createdAt: hoursAgoIso(93), status: "SENT", providerId: "demo-msg-004", error: null },
      { id: "demo-log-005", userId: DEMO_USER_ID, campaignId: "demo-camp-001", recipientId: "demo-rec-005", step: 1, toEmail: "david.kim@harborline.test", subject: "Quick question about Harborline's outbound deliverability", createdAt: hoursAgoIso(92), status: "SENT", providerId: "demo-msg-005", error: null },
      { id: "demo-log-006", userId: DEMO_USER_ID, campaignId: "demo-camp-001", recipientId: "demo-rec-006", step: 1, toEmail: "sofia.mendez@brightpath.test", subject: "Quick question about Brightpath's outbound deliverability", createdAt: hoursAgoIso(91), status: "FAILED", providerId: null, error: "550 5.1.1 Synthetic demo bounce" },
      { id: "demo-log-007", userId: DEMO_USER_ID, campaignId: "demo-camp-002", recipientId: "demo-rec-007", step: 1, toEmail: "liam.oconnor@summit-agency.test", subject: "Multi-inbox campaign pacing for Summit Agency", createdAt: hoursAgoIso(18), status: "SENT", providerId: "demo-msg-007", error: null },
      { id: "demo-log-008", userId: DEMO_USER_ID, campaignId: "demo-camp-002", recipientId: "demo-rec-008", step: 1, toEmail: "hana.sato@kestrel-media.test", subject: "Multi-inbox campaign pacing for Kestrel Media", createdAt: hoursAgoIso(16), status: "SENT", providerId: "demo-msg-008", error: null },
      { id: "demo-log-009", userId: DEMO_USER_ID, campaignId: "demo-camp-002", recipientId: "demo-rec-009", step: 1, toEmail: "noah.patel@crestview-digital.test", subject: "Multi-inbox campaign pacing for Crestview Digital", createdAt: hoursAgoIso(14), status: "SENT", providerId: "demo-msg-009", error: null }
    ],
    usageEvents: [
      { id: "demo-ue-001", userId: DEMO_USER_ID, campaignId: "demo-camp-001", recipientId: "demo-rec-001", step: 1, eventType: "EMAIL_SENT", createdAt: hoursAgoIso(96) },
      { id: "demo-ue-002", userId: DEMO_USER_ID, campaignId: "demo-camp-001", recipientId: "demo-rec-002", step: 1, eventType: "EMAIL_SENT", createdAt: hoursAgoIso(95) },
      { id: "demo-ue-003", userId: DEMO_USER_ID, campaignId: "demo-camp-001", recipientId: "demo-rec-003", step: 1, eventType: "EMAIL_SENT", createdAt: hoursAgoIso(94) },
      { id: "demo-ue-004", userId: DEMO_USER_ID, campaignId: "demo-camp-001", recipientId: "demo-rec-004", step: 1, eventType: "EMAIL_SENT", createdAt: hoursAgoIso(93) },
      { id: "demo-ue-005", userId: DEMO_USER_ID, campaignId: "demo-camp-001", recipientId: "demo-rec-005", step: 1, eventType: "EMAIL_SENT", createdAt: hoursAgoIso(92) },
      { id: "demo-ue-006", userId: DEMO_USER_ID, campaignId: "demo-camp-002", recipientId: "demo-rec-007", step: 1, eventType: "EMAIL_SENT", createdAt: hoursAgoIso(18) },
      { id: "demo-ue-007", userId: DEMO_USER_ID, campaignId: "demo-camp-002", recipientId: "demo-rec-008", step: 1, eventType: "EMAIL_SENT", createdAt: hoursAgoIso(16) },
      { id: "demo-ue-008", userId: DEMO_USER_ID, campaignId: "demo-camp-002", recipientId: "demo-rec-009", step: 1, eventType: "EMAIL_SENT", createdAt: hoursAgoIso(14) }
    ],
    passwordResetTokens: []
  };

  await fs.writeFile(storePath, JSON.stringify(storePayload, null, 2), "utf8");

  return {
    storePath,
    stateDir,
    demoEmail
  };
}
