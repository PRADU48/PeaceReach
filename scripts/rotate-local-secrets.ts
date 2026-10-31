import { randomBytes } from "node:crypto";
import { copyFile, readFile, writeFile } from "node:fs/promises";

type RotationStatus =
  | "rotated"
  | "added"
  | "unchanged"
  | "manual-rotation-required"
  | "missing"
  | "skipped";

const AUTO_ROTATE_KEYS = [
  "JWT_SECRET",
  "CRON_SECRET",
  "INTERNAL_WORKER_SECRET",
  "DISPATCH_WORKER_SECRET",
  "DELIVERABILITY_WEBHOOK_SECRET",
  "TOKEN_SIGNING_SECRET",
  "BETA_ADMIN_OVERRIDE_TOKEN"
] as const;

const FLAG_KEYS = {
  DISABLE_TURNSTILE: "false",
  TURNSTILE_ENABLED: "true"
} as const;

function timestampSlug() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function randomSecretHex32() {
  return randomBytes(32).toString("hex");
}

function parseEnvLine(line: string) {
  const match = line.match(/^(\s*)([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
  if (!match) return null;
  return {
    indent: match[1] ?? "",
    key: match[2] ?? "",
    rawValue: match[3] ?? ""
  };
}

function stringifyEnvLine(indent: string, key: string, value: string, previousRawValue?: string) {
  const quote = previousRawValue?.trim().startsWith("'") ? "'" : "\"";
  return `${indent}${key}=${quote}${value}${quote}`;
}

async function main() {
  const envPath = ".env";
  const backupPath = `.env.backup.${timestampSlug()}`;

  await copyFile(envPath, backupPath);
  const original = await readFile(envPath, "utf8");
  const lines = original.split(/\r?\n/);

  const status = new Map<string, RotationStatus>();
  const lineByKey = new Map<string, number>();
  const parsedByLine = new Map<number, { indent: string; key: string; rawValue: string }>();
  const envValues = new Map<string, string>();

  for (let index = 0; index < lines.length; index += 1) {
    const parsed = parseEnvLine(lines[index] ?? "");
    if (!parsed) continue;
    lineByKey.set(parsed.key, index);
    parsedByLine.set(index, parsed);
    const value = parsed.rawValue.trim().replace(/^['"]|['"]$/g, "");
    envValues.set(parsed.key, value);
  }

  for (const key of AUTO_ROTATE_KEYS) {
    const newValue = randomSecretHex32();
    if (lineByKey.has(key)) {
      const lineIndex = lineByKey.get(key)!;
      const parsed = parsedByLine.get(lineIndex)!;
      lines[lineIndex] = stringifyEnvLine(parsed.indent, key, newValue, parsed.rawValue);
      status.set(key, "rotated");
    } else {
      lines.push(`${key}="${newValue}"`);
      status.set(key, "added");
    }
  }

  // SUPABASE_URL: derive from NEXT_PUBLIC_SUPABASE_URL only if missing/empty.
  const supabaseUrlExisting = envValues.get("SUPABASE_URL");
  const nextPublicSupabaseUrl = envValues.get("NEXT_PUBLIC_SUPABASE_URL");
  if (!supabaseUrlExisting || supabaseUrlExisting.trim().length === 0) {
    if (nextPublicSupabaseUrl && nextPublicSupabaseUrl.trim().length > 0) {
      if (lineByKey.has("SUPABASE_URL")) {
        const lineIndex = lineByKey.get("SUPABASE_URL")!;
        const parsed = parsedByLine.get(lineIndex)!;
        lines[lineIndex] = stringifyEnvLine(parsed.indent, "SUPABASE_URL", nextPublicSupabaseUrl, parsed.rawValue);
      } else {
        lines.push(`SUPABASE_URL="${nextPublicSupabaseUrl}"`);
      }
      status.set("SUPABASE_URL", "added");
    } else {
      status.set("SUPABASE_URL", "missing");
    }
  } else {
    status.set("SUPABASE_URL", "unchanged");
  }

  for (const [key, expected] of Object.entries(FLAG_KEYS)) {
    if (lineByKey.has(key)) {
      const lineIndex = lineByKey.get(key)!;
      const parsed = parsedByLine.get(lineIndex)!;
      lines[lineIndex] = stringifyEnvLine(parsed.indent, key, expected, parsed.rawValue);
      status.set(key, "rotated");
    } else {
      lines.push(`${key}="${expected}"`);
      status.set(key, "added");
    }
  }

  // Do not auto-rotate ENCRYPTION_KEY because existing encrypted data may become unreadable.
  if (lineByKey.has("ENCRYPTION_KEY")) {
    status.set("ENCRYPTION_KEY", "manual-rotation-required");
  } else {
    status.set("ENCRYPTION_KEY", "missing");
  }

  await writeFile(envPath, `${lines.join("\n")}\n`, "utf8");

  console.log("Local secret rotation complete (redacted).");
  console.log(`- backup: ${backupPath}`);
  const orderedKeys = [
    ...AUTO_ROTATE_KEYS,
    "ENCRYPTION_KEY",
    "SUPABASE_URL",
    "DISABLE_TURNSTILE",
    "TURNSTILE_ENABLED"
  ];
  for (const key of orderedKeys) {
    const keyStatus = status.get(key) ?? "skipped";
    console.log(`- ${key}: ${keyStatus}`);
  }
}

void main();
