import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

function assert(condition: boolean, message: string) {
  if (!condition) throw new Error(message);
}

async function getRouteFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const res = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await getRouteFiles(res)));
    } else if (entry.isFile() && entry.name === "route.ts") {
      files.push(res);
    }
  }
  return files;
}

async function main() {
  // 1. Verify email webhook guardrails
  const emailWebhookRoute = await readFile("app/api/webhooks/emails/route.ts", "utf8");
  assert(!emailWebhookRoute.includes("searchParams.get(\"secret\")"), "email webhook route must not accept query secret");
  assert(emailWebhookRoute.includes("authorization"), "email webhook route must require header authorization");

  // 2. Verify delivery webhook guardrails
  const deliveryWebhookRoute = await readFile("app/api/webhooks/delivery/route.ts", "utf8");
  assert(!deliveryWebhookRoute.includes("searchParams.get(\"secret\")"), "delivery webhook route must not accept query secret");
  assert(deliveryWebhookRoute.includes("authorization"), "delivery webhook route must require header authorization");

  // 3. Verify all admin api routes requireAdminForRoute
  const adminRouteFiles = await getRouteFiles("app/api/admin");
  assert(adminRouteFiles.length > 0, "admin api routes must exist");
  for (const file of adminRouteFiles) {
    const content = await readFile(file, "utf8");
    assert(
      content.includes("requireAdminForRoute") || content.includes("requireAdminPageUser"),
      `Admin API route ${file} must enforce admin role check`
    );
  }

  console.log("Guardrail checks passed.");
}

void main();

