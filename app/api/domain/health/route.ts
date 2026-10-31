import { withApiErrorHandling } from "@/lib/error-core";
import { NextResponse } from "next/server";
import { requireApiAccess } from "@/lib/api-access";
import { checkDomainHealth } from "@/lib/domain-health";
import { listSmtpAccountsByUserId } from "@/lib/smtp-store";

const GETHandler = async function GET(request: Request) {
  const access = await requireApiAccess({ request, requireLegal: true, requirePlan: true });
  if (!access.ok) {
    return access.response;
  }

  const url = new URL(request.url);
  const domainParam = url.searchParams.get("domain");
  const smtpAccounts = await listSmtpAccountsByUserId(access.user.id);
  const fromEmail = smtpAccounts[0]?.fromEmail ?? null;

  const options: { fromEmail: string | null; domain?: string } = { fromEmail };
  if (domainParam) {
    options.domain = domainParam;
  }

  const report = await checkDomainHealth(options);

  return NextResponse.json({ report });
}

export const GET = withApiErrorHandling(GETHandler);
