import { __test__ } from "../cloudflare-worker/src/index";

type Env = {
  TOKEN_SIGNING_SECRET: string;
  APP_URL: string;
};

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(message);
  }
}

async function main() {
  const env = {
    TOKEN_SIGNING_SECRET: "x".repeat(64),
    APP_URL: "https://pacereach.com"
  } as Env;

  const valid = await __test__.createSignedToken(env as any, {
    action: "click",
    exp: Math.floor(Date.now() / 1000) + 120,
    nonce: "nonce12345678",
    eventId: "evt_123",
    url: "https://example.com/path"
  });

  const validResult = await __test__.verifySignedToken(env as any, valid, "click");
  assert(validResult.ok, "valid token should be accepted");

  const parts = valid.split(".");
  assert(parts.length === 2, "signed token must have payload and signature");
  const payload = parts[0]!;
  const sig = parts[1]!;
  const tamperedPayload = `${payload.slice(0, -1)}A.${sig}`;
  const tamperedPayloadResult = await __test__.verifySignedToken(env as any, tamperedPayload, "click");
  assert(!tamperedPayloadResult.ok, "tampered payload should be rejected");

  const tamperedSigChar = sig.slice(-1) === "A" ? "B" : "A";
  const tamperedSignature = `${payload}.${sig.slice(0, -1)}${tamperedSigChar}`;
  const tamperedSignatureResult = await __test__.verifySignedToken(env as any, tamperedSignature, "click");
  assert(!tamperedSignatureResult.ok, "tampered signature should be rejected");

  const expired = await __test__.createSignedToken(env as any, {
    action: "click",
    exp: Math.floor(Date.now() / 1000) - 10,
    nonce: "nonce12345678",
    eventId: "evt_123",
    url: "https://example.com/path"
  });
  const expiredResult = await __test__.verifySignedToken(env as any, expired, "click");
  assert(!expiredResult.ok, "expired token should be rejected");

  const wrongType = await __test__.createSignedToken(env as any, {
    action: "unsubscribe",
    exp: Math.floor(Date.now() / 1000) + 120,
    nonce: "nonce12345678",
    workspaceId: "w_1",
    email: "a@example.com"
  });
  const wrongTypeResult = await __test__.verifySignedToken(env as any, wrongType, "click");
  assert(!wrongTypeResult.ok, "wrong action token should be rejected");

  assert(__test__.isSafeRedirectUrl("https://example.com", env.APP_URL), "safe https URL should pass");
  assert(!__test__.isSafeRedirectUrl("javascript:alert(1)", env.APP_URL), "javascript URL should fail");

  console.log("Worker token security checks passed.");
}

void main();
