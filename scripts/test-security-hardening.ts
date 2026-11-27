import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { validateAndResolveSmtpTarget } from "../lib/smtp-security";
import { getAllowedAdminEmails } from "../lib/admin-access";
import { requireAdminForRoute } from "../lib/admin-api";
import { GET as logoutGet, POST as logoutPost } from "../app/api/auth/logout/route";
import { __test__ as workerTest } from "../cloudflare-worker/src/index";
import { upsertSmtpAccount, listSmtpAccountsByUserId } from "../lib/local-store";

test("SMTP SSRF: blocks localhost, private IPv4, IPv6 local, metadata IP, invalid hostnames, and bad ports", async () => {
  await assert.rejects(() => validateAndResolveSmtpTarget("localhost", 587), /not permitted|invalid/i);
  await assert.rejects(() => validateAndResolveSmtpTarget("127.0.0.1", 587), /not permitted/i);
  await assert.rejects(() => validateAndResolveSmtpTarget("10.0.0.5", 587), /not permitted/i);
  await assert.rejects(() => validateAndResolveSmtpTarget("172.16.0.10", 587), /not permitted/i);
  await assert.rejects(() => validateAndResolveSmtpTarget("192.168.1.1", 587), /not permitted/i);
  await assert.rejects(() => validateAndResolveSmtpTarget("169.254.169.254", 587), /not permitted/i);
  await assert.rejects(() => validateAndResolveSmtpTarget("metadata.google.internal", 587), /not permitted/i);
  await assert.rejects(() => validateAndResolveSmtpTarget("::1", 587), /not permitted/i);
  await assert.rejects(() => validateAndResolveSmtpTarget("fe80::1", 587), /not permitted/i);
  await assert.rejects(() => validateAndResolveSmtpTarget("fc00::1", 587), /not permitted/i);
  await assert.rejects(() => validateAndResolveSmtpTarget("::ffff:127.0.0.1", 587), /not permitted/i);
  await assert.rejects(() => validateAndResolveSmtpTarget("bad host!", 587), /invalid/i);
  await assert.rejects(() => validateAndResolveSmtpTarget("smtp.gmail.com", 22), /unsupported smtp port/i);

  // DNS rebinding / resolved private IP protection
  await assert.rejects(
    () =>
      validateAndResolveSmtpTarget("rebind.attacker.com", 587, {
        lookupFn: async () => [{ address: "169.254.169.254", family: 4 }]
      }),
    /restricted network address/i
  );

  // Permitted public SMTP host
  const resolved = await validateAndResolveSmtpTarget("smtp.sendgrid.net", 587, {
    lookupFn: async () => [{ address: "167.89.115.1", family: 4 }]
  });
  assert.equal(resolved.resolvedIp, "167.89.115.1");
  assert.equal(resolved.family, 4);
  assert.equal(resolved.port, 587);
});

test("SMTP TLS: lib/mailer.ts never sets rejectUnauthorized: false", async () => {
  const mailerSrc = await readFile("lib/mailer.ts", "utf8");
  assert.equal(mailerSrc.includes("rejectUnauthorized: false"), false);
  assert.ok(mailerSrc.includes("rejectUnauthorized: true"));
});

test("Tenant isolation: User A cannot overwrite User B's SmtpAccount via explicit ID", async () => {
  const userA = `user-a-${Date.now()}`;
  const userB = `user-b-${Date.now()}`;
  const emailB = `victim-${Date.now()}@example.com`;

  await upsertSmtpAccount(userB, {
    userId: userB,
    host: "smtp.sendgrid.net",
    port: 587,
    username: emailB,
    encryptedPassword: "enc-b-password",
    fromEmail: emailB,
    secure: false
  });

  const bAccounts = await listSmtpAccountsByUserId(userB);
  assert.equal(bAccounts.length, 1);
  const bId = bAccounts[0]!.id!;

  await assert.rejects(
    () =>
      upsertSmtpAccount(userA, {
        id: bId,
        userId: userA,
        host: "smtp.attacker.com",
        port: 587,
        username: "attacker@example.com",
        encryptedPassword: "enc-a-password",
        fromEmail: "attacker@example.com",
        secure: false
      }),
    /SMTP inbox not found/i
  );

  const bAccountsAfter = await listSmtpAccountsByUserId(userB);
  assert.equal(bAccountsAfter[0]!.fromEmail, emailB);
  assert.equal(bAccountsAfter[0]!.host, "smtp.sendgrid.net");
});

test("Admin CSRF: requireAdminForRoute rejects missing or cross-site Origin on POST", async () => {
  const missingOriginReq = new Request("https://app.example.com/api/admin/system", {
    method: "POST",
    body: JSON.stringify({})
  });
  const missingRes = await requireAdminForRoute(missingOriginReq);
  assert.equal(missingRes.ok, false);
  if (!missingRes.ok) {
    assert.equal(missingRes.response.status, 403);
  }

  const crossSiteReq = new Request("https://app.example.com/api/admin/system", {
    method: "POST",
    headers: {
      origin: "https://evil.example.com",
      "sec-fetch-site": "cross-site"
    },
    body: JSON.stringify({})
  });
  const crossRes = await requireAdminForRoute(crossSiteReq);
  assert.equal(crossRes.ok, false);
  if (!crossRes.ok) {
    assert.equal(crossRes.response.status, 403);
  }
});

test("Logout CSRF: GET /api/auth/logout returns 405 and POST requires CSRF Origin", async () => {
  const getRes = await logoutGet(new Request("https://app.example.com/api/auth/logout", { method: "GET" }));
  assert.equal(getRes.status, 405);

  const postNoOrigin = await logoutPost(new Request("https://app.example.com/api/auth/logout", { method: "POST" }));
  assert.equal(postNoOrigin.status, 403);
});

test("Signup error sanitization & unsubscribe HTML escaping", async () => {
  const signupSrc = await readFile("app/api/auth/signup/route.ts", "utf8");
  assert.equal(signupSrc.includes("dbRuntime:"), false);

  const unsubSrc = await readFile("app/api/unsubscribe/route.ts", "utf8");
  assert.ok(unsubSrc.includes("escapeHtml(result.email)"));
});

test("Admin config fails closed when ADMIN_EMAILS is unset or empty", () => {
  const prev = process.env.ADMIN_EMAILS;
  try {
    delete process.env.ADMIN_EMAILS;
    assert.deepEqual(getAllowedAdminEmails(), []);
    process.env.ADMIN_EMAILS = "   ";
    assert.deepEqual(getAllowedAdminEmails(), []);
  } finally {
    if (prev === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = prev;
  }
});

test("Cloudflare Worker: secret verification rejects missing/empty/wrong and UUID validator blocks injection", () => {
  assert.equal(workerTest.verifyBearerSecret(null, "secret123"), false);
  assert.equal(workerTest.verifyBearerSecret("Bearer ", ""), false);
  assert.equal(workerTest.verifyBearerSecret("Bearer undefined", undefined), false);
  assert.equal(workerTest.verifyBearerSecret("Bearer wrong", "secret123"), false);
  assert.equal(workerTest.verifyBearerSecret("Bearer secret123", "secret123"), true);

  assert.equal(workerTest.isValidUuid("550e8400-e29b-41d4-a716-446655440000"), true);
  assert.equal(workerTest.isValidUuid("not-a-uuid"), false);
  assert.equal(workerTest.isValidUuid("1&select=*"), false);
});
