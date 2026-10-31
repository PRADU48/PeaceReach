import { withApiErrorHandling } from "@/lib/error-core";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAccess } from "@/lib/api-access";
import {
  createApiToken,
  createAutomationRule,
  createExperiment,
  createWebhookEndpoint,
  createWhiteLabelReport,
  upsertTeamWorkspace
} from "@/lib/feature-center-store";
import { getPlanById, planSupportsFeature } from "@/lib/plan-limits";
import { getUserCampaignSummaries, getUserDashboardStats } from "@/lib/campaign-store";
import { enforceCsrfProtection } from "@/lib/security";

const workspaceSchema = z.object({
  action: z.literal("upsertWorkspace"),
  teamName: z.string().min(2).max(80),
  seats: z.coerce.number().int().min(1).max(100),
  members: z.array(
    z.object({
      email: z.string().email(),
      role: z.string().min(2).max(40)
    })
  ).max(25)
});

const experimentSchema = z.object({
  action: z.literal("createExperiment"),
  name: z.string().min(2).max(80),
  hypothesis: z.string().min(10).max(240),
  subjectA: z.string().min(3).max(160),
  subjectB: z.string().min(3).max(160),
  bodyA: z.string().min(10).max(6000),
  bodyB: z.string().min(10).max(6000),
  status: z.enum(["draft", "running"]).default("draft")
});

const automationSchema = z.object({
  action: z.literal("createAutomationRule"),
  name: z.string().min(2).max(80),
  trigger: z.string().min(5).max(160),
  actionValue: z.string().min(5).max(240),
  status: z.enum(["active", "paused"]).default("active")
});

const tokenSchema = z.object({
  action: z.literal("createApiToken"),
  name: z.string().min(2).max(80)
});

const webhookSchema = z.object({
  action: z.literal("createWebhook"),
  label: z.string().min(2).max(80),
  url: z.string().url(),
  eventType: z.string().min(3).max(80),
  status: z.enum(["active", "paused"]).default("active")
});

const reportSchema = z.object({
  action: z.literal("createReport"),
  clientName: z.string().min(2).max(80),
  brandName: z.string().min(2).max(80),
  summary: z.string().min(10).max(600),
  status: z.enum(["draft", "ready"]).default("draft")
});

const payloadSchema = z.discriminatedUnion("action", [
  workspaceSchema,
  experimentSchema,
  automationSchema,
  tokenSchema,
  webhookSchema,
  reportSchema
]);

function requireCapability(capability: Parameters<typeof planSupportsFeature>[1], planId: string | null | undefined) {
  const plan = getPlanById(planId);
  if (!plan) {
    return NextResponse.json(
      { error: "An active plan is required for this feature." },
      { status: 403 }
    );
  }
  if (!planSupportsFeature(plan, capability)) {
    return NextResponse.json(
      { error: `${plan.name} does not include this feature.` },
      { status: 403 }
    );
  }

  return null;
}

const POSTHandler = async function POST(request: Request) {
  const csrfResponse = enforceCsrfProtection(request);
  if (csrfResponse) {
    return csrfResponse;
  }

  const access = await requireApiAccess({
    request,
    requireLegal: true,
    requirePlan: true
  });
  if (!access.ok) {
    return access.response;
  }
  const { user } = access;

  const body = await request.json();
  const parsed = payloadSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid feature-center input" }, { status: 400 });
  }

  const payload = parsed.data;

  switch (payload.action) {
    case "upsertWorkspace": {
      const denied = requireCapability("teamWorkspace", user.currentPlanId);
      if (denied) return denied;

      const result = await upsertTeamWorkspace(user.id, {
        teamName: payload.teamName,
        seats: payload.seats,
        members: payload.members
      });

      return NextResponse.json({ success: true, workspace: result });
    }
    case "createExperiment": {
      const denied = requireCapability("abTesting", user.currentPlanId);
      if (denied) return denied;

      const result = await createExperiment(user.id, {
        name: payload.name,
        hypothesis: payload.hypothesis,
        subjectA: payload.subjectA,
        subjectB: payload.subjectB,
        bodyA: payload.bodyA,
        bodyB: payload.bodyB,
        status: payload.status
      });

      return NextResponse.json({ success: true, experiment: result });
    }
    case "createAutomationRule": {
      const denied = requireCapability("advancedAutomation", user.currentPlanId);
      if (denied) return denied;

      const result = await createAutomationRule(user.id, {
        name: payload.name,
        trigger: payload.trigger,
        action: payload.actionValue,
        status: payload.status
      });

      return NextResponse.json({ success: true, automationRule: result });
    }
    case "createApiToken": {
      const denied = requireCapability("apiAccess", user.currentPlanId);
      if (denied) return denied;

      const result = await createApiToken(user.id, payload.name);
      return NextResponse.json({ success: true, apiToken: result });
    }
    case "createWebhook": {
      const denied = requireCapability("apiAccess", user.currentPlanId);
      if (denied) return denied;

      const result = await createWebhookEndpoint(user.id, {
        label: payload.label,
        url: payload.url,
        eventType: payload.eventType,
        status: payload.status
      });

      return NextResponse.json({ success: true, webhook: result });
    }
    case "createReport": {
      const denied = requireCapability("whiteLabelReports", user.currentPlanId);
      if (denied) return denied;

      const [campaigns, stats] = await Promise.all([
        getUserCampaignSummaries(user.id, 10),
        getUserDashboardStats(user.id)
      ]);
      const sent = campaigns.reduce((sum, campaign) => sum + (campaign.stats?.sent || 0), 0);
      const failed = campaigns.reduce((sum, campaign) => sum + (campaign.stats?.failed || 0), 0);
      const summary = `${payload.summary}\n\nOperational snapshot: ${sent} sent, ${failed} failed, ${stats.runningCount} active campaign(s), ${stats.sentToday} sent today.`;

      const result = await createWhiteLabelReport(user.id, {
        clientName: payload.clientName,
        brandName: payload.brandName,
        summary,
        status: payload.status
      });

      return NextResponse.json({ success: true, report: result });
    }
  }

  return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
}

export const POST = withApiErrorHandling(POSTHandler);
