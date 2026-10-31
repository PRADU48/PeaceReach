import fs from "fs";
import path from "path";
import { Client } from "pg";

function loadEnv(envPath: string) {
  if (!fs.existsSync(envPath)) return {};
  const txt = fs.readFileSync(envPath, "utf8");
  const out: Record<string, string> = {};
  for (const line of txt.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim();
    let val = trimmed.slice(idx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

async function main() {
  const repoRoot = path.resolve(__dirname, "..");
  const envPath = path.join(repoRoot, ".env");
  const env = loadEnv(envPath);

  const dbUrl = env.DATABASE_URL || env.SUPABASE_DB_URL || process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;
  if (!dbUrl) {
    console.error("No DATABASE_URL or SUPABASE_DB_URL found in .env or environment.");
    process.exit(2);
  }

  const client = new Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } as any });
  try {
    await client.connect();
    const res = await client.query("SELECT 1 as ok");
    if (res && res.rows && res.rows[0] && res.rows[0].ok === 1) {
      console.log("DB connection successful (SELECT 1 returned 1).");
      await client.end();
      process.exit(0);
    }
    console.error("DB connected but unexpected query result.");
    await client.end();
    process.exit(3);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("DB connection failed:", msg);
    try { await client.end(); } catch (_) {}
    process.exit(1);
  }
}

main();
