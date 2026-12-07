import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

function loadEnvFile(filePath: string): void {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Demo environment file not found: ${filePath}`);
  }

  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;

    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

async function main() {
  const demoEnvPath = path.resolve(process.cwd(), ".env.demo.local");
  loadEnvFile(demoEnvPath);

  if (process.env.DEMO_MODE !== "true" || process.env.DEMO_LOCAL_AUTH !== "true") {
    throw new Error("DEMO_MODE=true and DEMO_LOCAL_AUTH=true must be set in .env.demo.local");
  }

  // Ensure no external database is used in local demo mode.
  delete process.env.DATABASE_URL;
  delete process.env.SUPABASE_DB_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;

  const { seedLocalDemoEnvironment } = await import("@/lib/demo-adapter");
  const seeded = await seedLocalDemoEnvironment();

  const port = process.env.PORT || "3000";
  console.log(`[PeaceReach Demo] Local demo store seeded at ${seeded.storePath}`);
  console.log(`[PeaceReach Demo] Demo login email: ${seeded.demoEmail}`);
  console.log(`[PeaceReach Demo] DEMO_EMAIL_SEND_ENABLED=${process.env.DEMO_EMAIL_SEND_ENABLED ?? "false"}`);
  console.log(`[PeaceReach Demo] Starting Next.js on http://127.0.0.1:${port} ...`);

  const nextBin = path.resolve(process.cwd(), "node_modules", ".bin", "next");
  const child = spawn(nextBin, ["dev", "--turbo", "-p", port], {
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_ENV: "development"
    }
  });

  const forwardSignal = (signal: NodeJS.Signals) => {
    if (!child.killed) {
      child.kill(signal);
    }
  };

  process.on("SIGINT", () => forwardSignal("SIGINT"));
  process.on("SIGTERM", () => forwardSignal("SIGTERM"));

  child.on("exit", (code) => {
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error("[PeaceReach Demo] Failed to start:", err instanceof Error ? err.message : err);
  process.exit(1);
});
