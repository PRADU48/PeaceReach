import { withApiErrorHandling } from "@/lib/error-core";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { acceptLatestLegalPolicies } from "@/lib/local-store";
import {
  LEGAL_ACCEPTANCE_VERSION,
  PRIVACY_POLICY_VERSION,
  TERMS_OF_SERVICE_VERSION
} from "@/lib/legal";
import { enforceCsrfProtection } from "@/lib/security";

const legalAcceptanceSchema = z.object({
  acceptedTerms: z.literal(true),
  acceptedPrivacy: z.literal(true),
  termsVersion: z.string().min(1),
  privacyVersion: z.string().min(1),
  legalVersion: z.string().min(1)
});

const POSTHandler = async function POST(request: Request) {
  const csrfResponse = enforceCsrfProtection(request);
  if (csrfResponse) {
    return csrfResponse;
  }

  const user = await getCurrentUser();

  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = legalAcceptanceSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: "You must accept both the Terms of Service and Privacy Policy to continue." },
      { status: 400 }
    );
  }

  if (
    parsed.data.legalVersion !== LEGAL_ACCEPTANCE_VERSION ||
    parsed.data.termsVersion !== TERMS_OF_SERVICE_VERSION ||
    parsed.data.privacyVersion !== PRIVACY_POLICY_VERSION
  ) {
    return NextResponse.json({ error: "Legal policy version mismatch. Refresh and try again." }, { status: 400 });
  }

  await acceptLatestLegalPolicies(user.id);

  return NextResponse.json({ ok: true }, { status: 200 });
}

export const POST = withApiErrorHandling(POSTHandler);
