import { readFileSync, existsSync } from "node:fs";
import { validateRuntimeEnv } from "../lib/env";

function parseDotEnv(content: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const eq = line.indexOf("=");
    if (eq < 0) continue;

    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

function loadReleaseEnv(): NodeJS.ProcessEnv {
  if (!existsSync(".env")) {
    return process.env;
  }

  return {
    ...process.env,
    ...parseDotEnv(readFileSync(".env", "utf8")),
    NODE_ENV: "production"
  };
}

try {
  console.log("Starting redacted production environment validation...");
  validateRuntimeEnv({ mode: "production", env: loadReleaseEnv(), throwOnError: true });
  console.log("Environment validation successful. Required variables are present and policy checks passed.");
  process.exit(0);
} catch (error: unknown) {
  console.error("Environment validation failed.");
  if (error && typeof error === "object" && "issues" in error && Array.isArray(error.issues)) {
    for (const issue of error.issues) {
      if (issue && typeof issue === "object" && "key" in issue) {
        console.error(`- ${String(issue.key)}: invalid`);
      }
    }
  } else {
    console.error("- env: invalid");
  }
  process.exit(1);
}
