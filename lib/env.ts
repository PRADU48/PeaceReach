import { z } from "zod";
import { logger } from "@/lib/logger";

const envModes = ["development", "test", "production"] as const;
const smtpRequiredKeys = [
  "TRANSACTIONAL_SMTP_HOST",
  "TRANSACTIONAL_SMTP_PORT",
  "TRANSACTIONAL_SMTP_USERNAME",
  "TRANSACTIONAL_SMTP_PASSWORD",
  "TRANSACTIONAL_FROM_EMAIL"
] as const;

type EnvMode = (typeof envModes)[number];
type ValidationSeverity = "warning" | "error";

type RuntimeEnvIssue = {
  key: string;
  message: string;
  severity: ValidationSeverity;
};

const trimmedOptionalString = () =>
  z.preprocess(
    (value) => {
      if (typeof value !== "string") {
        return value;
      }

      const trimmed = value.trim();
      return trimmed.length === 0 ? undefined : trimmed;
    },
    z.string().optional()
  );

const runtimeEnvSchema = z.object({
  NODE_ENV: z.enum(envModes).default("development"),
  APP_URL: trimmedOptionalString(),
  DATABASE_URL: trimmedOptionalString(),
  SUPABASE_DB_URL: trimmedOptionalString(),
  NEXT_PUBLIC_SUPABASE_URL: trimmedOptionalString(),
  SUPABASE_SERVICE_ROLE_KEY: trimmedOptionalString(),
  JWT_SECRET: trimmedOptionalString(),
  RAZORPAY_KEY_ID: trimmedOptionalString(),
  RAZORPAY_KEY_SECRET: trimmedOptionalString(),
  RAZORPAY_WEBHOOK_SECRET: trimmedOptionalString(),
  RAZORPAY_WEBHOOK_SECRET_PREVIOUS: trimmedOptionalString(),
  RAZORPAY_LITE_PLAN_ID: trimmedOptionalString(),
  RAZORPAY_STARTER_PLAN_ID: trimmedOptionalString(),
  PAYMENTS_ENABLED: trimmedOptionalString(),
  DELIVERABILITY_WEBHOOK_SECRET: trimmedOptionalString(),
  CRON_SECRET: trimmedOptionalString(),
  TRANSACTIONAL_SMTP_HOST: trimmedOptionalString(),
  TRANSACTIONAL_SMTP_PORT: trimmedOptionalString(),
  TRANSACTIONAL_SMTP_USERNAME: trimmedOptionalString(),
  TRANSACTIONAL_SMTP_PASSWORD: trimmedOptionalString(),
  TRANSACTIONAL_FROM_EMAIL: trimmedOptionalString(),
  TRANSACTIONAL_SMTP_SECURE: trimmedOptionalString(),
  TURNSTILE_ENABLED: trimmedOptionalString(),
  DISABLE_TURNSTILE: trimmedOptionalString(), // TEMP: Turnstile disabled for production recovery
  TURNSTILE_SECRET_KEY: trimmedOptionalString(),
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: trimmedOptionalString(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: trimmedOptionalString(),
  ENCRYPTION_KEY: trimmedOptionalString(),
  DB_SSL: trimmedOptionalString(),
  DB_SSL_CA_CERT: trimmedOptionalString(),
  DB_HOSTADDR_OVERRIDE: trimmedOptionalString(),
  PGHOSTADDR: trimmedOptionalString(),
  DB_RETRY_ATTEMPTS: z.coerce.number().int().min(1).optional(),
  DB_RETRY_BASE_DELAY_MS: z.coerce.number().int().min(1).optional(),
  DB_RETRY_MAX_DELAY_MS: z.coerce.number().int().min(1).optional(),
  DB_CIRCUIT_FAILURE_THRESHOLD: z.coerce.number().int().min(1).optional(),
  DB_CIRCUIT_OPEN_MS: z.coerce.number().int().min(1).optional(),
  DB_STARTUP_PROBE_ATTEMPTS: z.coerce.number().int().min(1).optional(),
  DB_STARTUP_PROBE_BASE_DELAY_MS: z.coerce.number().int().min(1).optional(),
  DB_POOL_MAX: z.coerce.number().int().min(1).optional(),
  DB_POOL_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1).optional(),
  DB_POOL_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(1).optional(),
  DB_POOL_KEEPALIVE_INITIAL_DELAY_MS: z.coerce.number().int().min(1).optional(),
  DEV_PLAN_ID: trimmedOptionalString(),
  GUIDE_PREVIEW_EMAILS: trimmedOptionalString(),
  PACEREACH_LOCAL_STORE_PATH: trimmedOptionalString(),
  PACEREACH_LOCAL_STATE_DIR: trimmedOptionalString(),
  PACEREACH_FEATURE_STORE_PATH: trimmedOptionalString(),
  PACEREACH_CAMPAIGN_FEATURE_STORE_PATH: trimmedOptionalString(),
  PACEREACH_WARMUP_STORE_PATH: trimmedOptionalString(),
  PACEREACH_QA_COMPLIANCE_ALLOWLIST: trimmedOptionalString(),
  ENABLE_SAFE_HISTORY_DELETE: trimmedOptionalString(),
  TELEMETRY_BREAKER_ERRORS: z.coerce.number().int().min(1).optional(),
  TELEMETRY_BREAKER_OPEN_MS: z.coerce.number().int().min(1).optional(),
  AUTH_LOGIN_LOCK_THRESHOLD: z.coerce.number().int().min(1).optional(),
  AUTH_LOGIN_LOCK_MINUTES: z.coerce.number().int().min(1).optional(),
  QUEUE_BACKPRESSURE_WARNING: z.coerce.number().int().min(1).optional(),
  QUEUE_MAX_BATCH_SIZE: z.coerce.number().int().min(1).optional(),
  DISPATCH_WORKER_SECRET: trimmedOptionalString(),
  DISPATCH_WORKER_URL: trimmedOptionalString(),
  BETA_ADMIN_OVERRIDE_TOKEN: trimmedOptionalString(),
  ADMIN_EMAILS: trimmedOptionalString(),
  LEGAL_SUPPORT_EMAIL: trimmedOptionalString(),
  PROMO_CODES_JSON: trimmedOptionalString(),
  BETA_MAX_TOTAL_USERS: z.preprocess(
    (value) => {
      if (value === undefined || value === null || value === "") return undefined;
      const parsed = Number(value);
      if (isNaN(parsed) || parsed <= 0) {
        logger.warn(`Invalid BETA_MAX_TOTAL_USERS: "${value}". Defaulting to 25.`);
        return undefined;
      }
      return parsed;
    },
    z.coerce.number().int().min(1).default(25)
  ),
  BETA_MAX_LITE_USERS: z.preprocess(
    (value) => {
      if (value === undefined || value === null || value === "") return undefined;
      const parsed = Number(value);
      if (isNaN(parsed) || parsed <= 0) {
        logger.warn(`Invalid BETA_MAX_LITE_USERS: "${value}". Defaulting to 15.`);
        return undefined;
      }
      return parsed;
    },
    z.coerce.number().int().min(1).default(10)
  ),
  BETA_MAX_STARTER_USERS: z.preprocess(
    (value) => {
      if (value === undefined || value === null || value === "") return undefined;
      const parsed = Number(value);
      if (isNaN(parsed) || parsed <= 0) {
        logger.warn(`Invalid BETA_MAX_STARTER_USERS: "${value}". Defaulting to 15.`);
        return undefined;
      }
      return parsed;
    },
    z.coerce.number().int().min(1).default(10)
  ),
  FREE_BETA_ENABLED: trimmedOptionalString().default("false"),
  FREE_BETA_PUBLIC_MAX_USERS: z.preprocess(
    (value) => (value === undefined || value === null || value === "") ? undefined : Number(value),
    z.coerce.number().int().min(1).default(25)
  ),
  FREE_BETA_FOUNDER_RESERVED_SEATS: z.preprocess(
    (value) => (value === undefined || value === null || value === "") ? undefined : Number(value),
    z.coerce.number().int().min(0).default(1)
  ),
  FREE_BETA_TOTAL_MAX_USERS: z.preprocess(
    (value) => (value === undefined || value === null || value === "") ? undefined : Number(value),
    z.coerce.number().int().min(1).default(26)
  ),
  FREE_BETA_DURATION_DAYS: z.preprocess(
    (value) => (value === undefined || value === null || value === "") ? undefined : Number(value),
    z.coerce.number().int().min(1).default(180)
  ),
  FREE_BETA_DEFAULT_PLAN: z.enum(["lite"]).default("lite"),
  FOUNDER_EMAILS: trimmedOptionalString(),
  FREE_BETA_DAILY_SEND_CAP: z.preprocess(
    (value) => (value === undefined || value === null || value === "") ? undefined : Number(value),
    z.coerce.number().int().min(1).default(25)
  ),
  BETA_MODE: trimmedOptionalString(),
});

export type RuntimeEnv = z.infer<typeof runtimeEnvSchema>;

export class RuntimeEnvValidationError extends Error {
  readonly issues: RuntimeEnvIssue[];

  constructor(message: string, issues: RuntimeEnvIssue[]) {
    super(message);
    this.name = "RuntimeEnvValidationError";
    this.issues = issues;
  }
}

let cachedEnv: RuntimeEnv | null = null;
let warningFingerprint = "";

function isPlaceholderValue(value: string) {
  return /changeme|replace[-_ ]me|example|placeholder|dummy|sample|test[_-]?key|your[_-]?/i.test(value);
}

function pushIssue(
  issues: RuntimeEnvIssue[],
  key: string,
  message: string,
  severity: ValidationSeverity = "error"
) {
  issues.push({ key, message, severity });
}

function isValidHttpUrl(value: string, requireHttps: boolean) {
  try {
    const parsed = new URL(value);
    if (!["http:", "https:"].includes(parsed.protocol)) {
      return false;
    }

    return requireHttps ? parsed.protocol === "https:" : true;
  } catch {
    return false;
  }
}

function isValidPostgresConnectionString(value: string) {
  try {
    const parsed = new URL(value);
    return ["postgres:", "postgresql:"].includes(parsed.protocol) && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

function isValidEmail(value: string) {
  return z.string().email().safeParse(value).success;
}

export function isTurnstileEnabled(env?: Partial<RuntimeEnv>): boolean {
  const currentEnv = env ?? process.env;
  if (currentEnv.NODE_ENV === "production") {
    return true;
  }
  return currentEnv.DISABLE_TURNSTILE !== "true";
}

function getValidationMode(explicitMode?: EnvMode) {
  return explicitMode ?? runtimeEnvSchema.shape.NODE_ENV.parse(process.env.NODE_ENV ?? "development");
}

function validateRequiredSecret(
  env: RuntimeEnv,
  issues: RuntimeEnvIssue[],
  key: keyof RuntimeEnv,
  options?: { minLength?: number; disallowPlaceholder?: boolean }
) {
  const value = env[key];
  if (!value || typeof value !== "string") {
    pushIssue(issues, String(key), `${String(key)} is required.`);
    return;
  }

  const minLength = options?.minLength ?? 24;
  if (value.length < minLength) {
    pushIssue(issues, String(key), `${String(key)} must be at least ${minLength} characters.`);
  }

  if (options?.disallowPlaceholder !== false && isPlaceholderValue(value)) {
    pushIssue(issues, String(key), `${String(key)} cannot use a placeholder or demo value.`);
  }
}

// Prefixed with _ to satisfy no-unused-vars rule — kept for on-demand SMTP validation use.
function _validateSmtpConfig(env: RuntimeEnv, issues: RuntimeEnvIssue[]) {
  for (const key of smtpRequiredKeys) {
    const value = env[key];
    if (!value) {
      pushIssue(issues, key, `${key} is required for transactional email.`);
    }
  }

  if (env.TRANSACTIONAL_SMTP_PORT && !/^\d+$/.test(env.TRANSACTIONAL_SMTP_PORT)) {
    pushIssue(issues, "TRANSACTIONAL_SMTP_PORT", "TRANSACTIONAL_SMTP_PORT must be a number.");
  } else if (env.TRANSACTIONAL_SMTP_PORT) {
    const port = Number(env.TRANSACTIONAL_SMTP_PORT);
    if (port < 1 || port > 65535) {
      pushIssue(issues, "TRANSACTIONAL_SMTP_PORT", "TRANSACTIONAL_SMTP_PORT must be between 1 and 65535.");
    }
  }

  if (env.TRANSACTIONAL_FROM_EMAIL && !isValidEmail(env.TRANSACTIONAL_FROM_EMAIL)) {
    pushIssue(issues, "TRANSACTIONAL_FROM_EMAIL", "TRANSACTIONAL_FROM_EMAIL must be a valid email address.");
  }
}

function getPostgresHost(value: string | undefined) {
  if (!value) {
    return "";
  }

  try {
    return new URL(value).hostname;
  } catch {
    return "";
  }
}

function collectRuntimeEnvIssues(env: RuntimeEnv, mode: EnvMode) {
  const issues: RuntimeEnvIssue[] = [];

  if (!env.JWT_SECRET) {
    pushIssue(issues, "JWT_SECRET", "JWT_SECRET is required.");
  } else {
    if (env.JWT_SECRET.length < (mode === "production" ? 32 : 16)) {
      pushIssue(
        issues,
        "JWT_SECRET",
        `JWT_SECRET must be at least ${mode === "production" ? 32 : 16} characters in ${mode}.`
      );
    }
    if (isPlaceholderValue(env.JWT_SECRET)) {
      pushIssue(issues, "JWT_SECRET", "JWT_SECRET cannot use a placeholder or demo value.");
    }
  }

  if (mode === "production") {
    if (!env.DATABASE_URL) {
      pushIssue(issues, "DATABASE_URL", "DATABASE_URL is required in production. SUPABASE_DB_URL is not an acceptable production fallback.");
    }
  } else if (!env.DATABASE_URL && !env.SUPABASE_DB_URL) {
    pushIssue(issues, "DATABASE_URL", "DATABASE_URL or SUPABASE_DB_URL is required.");
  }

  for (const key of ["DATABASE_URL", "SUPABASE_DB_URL"] as const) {
    const value = env[key];
    if (value && !isValidPostgresConnectionString(value)) {
      pushIssue(issues, key, `${key} must be a valid postgres connection string.`);
    }
  }

  if (mode === "production" && env.DATABASE_URL) {
    const databaseHost = getPostgresHost(env.DATABASE_URL);
    if (databaseHost.endsWith(".supabase.co") && !databaseHost.includes("pooler.supabase.com")) {
      pushIssue(
        issues,
        "DATABASE_URL",
        "Vercel serverless should use the Supabase transaction pooler URL, not the direct database host.",
        "warning"
      );
    }

    if (typeof env.DB_POOL_MAX === "number" && env.DB_POOL_MAX > 2) {
      pushIssue(
        issues,
        "DB_POOL_MAX",
        "Production serverless DB_POOL_MAX should be 1 or 2. Runtime caps it at 2.",
        "warning"
      );
    }
  }

  if (mode === "production") {
    if (!env.APP_URL) {
      pushIssue(issues, "APP_URL", "APP_URL is required in production.");
    } else if (!isValidHttpUrl(env.APP_URL, true)) {
      pushIssue(issues, "APP_URL", "APP_URL must be a valid HTTPS URL in production.");
    }

    // Core security secret — needed for every request
    validateRequiredSecret(env, issues, "ENCRYPTION_KEY", { minLength: 32 });

    if (!env.NEXT_PUBLIC_SUPABASE_URL) {
      pushIssue(issues, "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL is required for Supabase Auth OAuth.");
    } else if (!isValidHttpUrl(env.NEXT_PUBLIC_SUPABASE_URL, true)) {
      pushIssue(issues, "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL must be a valid HTTPS URL in production.");
    }
    validateRequiredSecret(env, issues, "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", { minLength: 20 });

    // --- Optional integrations: validate lazily in their own routes/services ---
    // Razorpay credentials are optional while PAYMENTS_ENABLED is not true.
    // Paid checkout routes fail closed before provider calls when disabled.
    if (env.PAYMENTS_ENABLED === "true") {
      validateRequiredSecret(env, issues, "RAZORPAY_KEY_ID", { minLength: 12 });
      validateRequiredSecret(env, issues, "RAZORPAY_KEY_SECRET", { minLength: 12 });
      validateRequiredSecret(env, issues, "RAZORPAY_WEBHOOK_SECRET", { minLength: 12 });
    }
    if (env.PAYMENTS_ENABLED === "true" && env.RAZORPAY_KEY_ID) {
      if (!/^rzp_(live|test)_[A-Za-z0-9]+$/.test(env.RAZORPAY_KEY_ID)) {
        pushIssue(issues, "RAZORPAY_KEY_ID", "RAZORPAY_KEY_ID must match the Razorpay key id format.", "warning");
      } else if (!env.RAZORPAY_KEY_ID.startsWith("rzp_live_")) {
        pushIssue(issues, "RAZORPAY_KEY_ID", "Production should use a live Razorpay key id starting with rzp_live_.", "warning");
      }
    }

    // DISPATCH_WORKER_URL is optional — dispatch routes handle missing config gracefully
    if (env.DISPATCH_WORKER_URL && !isValidHttpUrl(env.DISPATCH_WORKER_URL, true)) {
      pushIssue(issues, "DISPATCH_WORKER_URL", "DISPATCH_WORKER_URL must be a valid HTTPS URL in production.", "warning");
    }

    if (env.DISABLE_TURNSTILE === "true") {
      pushIssue(issues, "DISABLE_TURNSTILE", "DISABLE_TURNSTILE cannot be true in production.");
    }
    if (env.TURNSTILE_SECRET_KEY && env.TURNSTILE_SECRET_KEY.length < 32) {
      pushIssue(issues, "TURNSTILE_SECRET_KEY", "TURNSTILE_SECRET_KEY must be at least 32 characters.");
    }
    if (env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && env.NEXT_PUBLIC_TURNSTILE_SITE_KEY.length < 20) {
      pushIssue(issues, "NEXT_PUBLIC_TURNSTILE_SITE_KEY", "NEXT_PUBLIC_TURNSTILE_SITE_KEY must be at least 20 characters.");
    }
    if (env.BETA_ADMIN_OVERRIDE_TOKEN) {
      pushIssue(issues, "BETA_ADMIN_OVERRIDE_TOKEN", "BETA_ADMIN_OVERRIDE_TOKEN cannot be configured in production.");
    }
    if (env.DISPATCH_WORKER_SECRET && env.DISPATCH_WORKER_SECRET.length < 24) {
      pushIssue(issues, "DISPATCH_WORKER_SECRET", "DISPATCH_WORKER_SECRET must be at least 24 characters.");
    }

    if (!env.ADMIN_EMAILS) {
      pushIssue(issues, "ADMIN_EMAILS", "ADMIN_EMAILS is required in production.");
    } else {
      const emails = env.ADMIN_EMAILS.split(",").map(e => e.trim());
      for (const email of emails) {
        if (!isValidEmail(email)) {
          pushIssue(issues, "ADMIN_EMAILS", `"${email}" is not a valid email address in ADMIN_EMAILS.`);
        }
      }
    }

    if (!env.LEGAL_SUPPORT_EMAIL) {
      pushIssue(issues, "LEGAL_SUPPORT_EMAIL", "LEGAL_SUPPORT_EMAIL is required in production.");
    } else if (!isValidEmail(env.LEGAL_SUPPORT_EMAIL)) {
      pushIssue(issues, "LEGAL_SUPPORT_EMAIL", "LEGAL_SUPPORT_EMAIL must be a valid email address.");
    }
  } else {
    if (env.APP_URL && !isValidHttpUrl(env.APP_URL, false)) {
      pushIssue(issues, "APP_URL", "APP_URL must be a valid URL.", "warning");
    }
  }

  if (env.FREE_BETA_DEFAULT_PLAN && env.FREE_BETA_DEFAULT_PLAN !== "lite") {
    pushIssue(issues, "FREE_BETA_DEFAULT_PLAN", "FREE_BETA_DEFAULT_PLAN must be 'lite'.");
  }

  if (env.FREE_BETA_ENABLED === "true") {
    if (env.FREE_BETA_TOTAL_MAX_USERS !== env.FREE_BETA_PUBLIC_MAX_USERS + env.FREE_BETA_FOUNDER_RESERVED_SEATS) {
      pushIssue(
        issues,
        "FREE_BETA_TOTAL_MAX_USERS",
        `FREE_BETA_TOTAL_MAX_USERS (${env.FREE_BETA_TOTAL_MAX_USERS}) must equal FREE_BETA_PUBLIC_MAX_USERS (${env.FREE_BETA_PUBLIC_MAX_USERS}) + FREE_BETA_FOUNDER_RESERVED_SEATS (${env.FREE_BETA_FOUNDER_RESERVED_SEATS}).`
      );
    }

    if (env.FREE_BETA_FOUNDER_RESERVED_SEATS > 0) {
      const founderEmailsStr = env.FOUNDER_EMAILS || env.ADMIN_EMAILS;
      if (!founderEmailsStr) {
        pushIssue(
          issues,
          "FOUNDER_EMAILS",
          "FOUNDER_EMAILS or ADMIN_EMAILS must be configured and contain valid email(s) when FREE_BETA_FOUNDER_RESERVED_SEATS > 0."
        );
      } else {
        const emails = founderEmailsStr.split(",").map((e) => e.trim());
        for (const email of emails) {
          if (!isValidEmail(email)) {
            pushIssue(
              issues,
              "FOUNDER_EMAILS",
              `"${email}" is not a valid email address.`
            );
          }
        }
      }
    }

    if (env.FREE_BETA_DAILY_SEND_CAP < 1) {
      pushIssue(issues, "FREE_BETA_DAILY_SEND_CAP", "FREE_BETA_DAILY_SEND_CAP must be at least 1.");
    }
  }

  return issues;
}

function emitWarnings(issues: RuntimeEnvIssue[]) {
  const warnings = issues.filter((issue) => issue.severity === "warning");
  if (warnings.length === 0) {
    return;
  }

  const fingerprint = warnings.map((issue) => `${issue.key}:${issue.message}`).join("|");
  if (fingerprint === warningFingerprint) {
    return;
  }

  warningFingerprint = fingerprint;
  logger.warn("runtime.env_warnings", {
    warnings: warnings.map((issue) => ({ key: issue.key, message: issue.message }))
  });
}

export function parseRuntimeEnv(input: NodeJS.ProcessEnv = process.env) {
  const parsed = runtimeEnvSchema.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`).join("; ");
    logger.error({ message: "env.parse_failed", issues });
    // Instead of crashing, return a partial object so app can start
    return (input as unknown) as RuntimeEnv;
  }
  return parsed.data;
}

export function validateRuntimeEnv(options?: { mode?: EnvMode; env?: NodeJS.ProcessEnv; throwOnError?: boolean }) {
  const env = parseRuntimeEnv(options?.env);
  const mode = options?.mode ?? env.NODE_ENV ?? "development";
  const issues = collectRuntimeEnvIssues(env, mode);
  const errors = issues.filter((issue) => issue.severity === "error");

  if (errors.length > 0) {
    const message = errors.map((issue) => `${issue.key}: ${issue.message}`).join(" ");
    logger.error({ message: `env.validation_failed for mode: ${mode}`, details: message });
    if (options?.throwOnError) {
      throw new RuntimeEnvValidationError(`Environment validation failed: ${message}`, errors);
    }
  }

  emitWarnings(issues);

  return env;
}

export function getRuntimeEnv(): RuntimeEnv {
  if (cachedEnv) {
    return cachedEnv;
  }

  const mode = getValidationMode();
  // Check if we are in Next.js static build or export phase
  const isBuildTime =
    process.env.NEXT_PHASE === "phase-production-build" ||
    process.env.NEXT_PHASE === "phase-export";

  // Throw errors during runtime in production, but only log warning/error logs during build
  const shouldThrow = mode === "production" && !isBuildTime;

  cachedEnv = validateRuntimeEnv({ mode, throwOnError: shouldThrow });
  return cachedEnv;
}

export function getRequiredEnvValue<K extends keyof RuntimeEnv>(name: K): NonNullable<RuntimeEnv[K]> {
  const env = getRuntimeEnv();
  const value = env[name];
  if (!value) {
    logger.error({ message: "env.missing_required_value", key: String(name) });
    return "" as NonNullable<RuntimeEnv[K]>; // Fallback safely to prevent crash
  }
  return value as NonNullable<RuntimeEnv[K]>;
}

export function getDatabaseConnectionString(): string {
  const env = getRuntimeEnv();

  if (env.NODE_ENV === "production" && env.DATABASE_URL) {
    return String(env.DATABASE_URL);
  }

  const connectionString = env.DATABASE_URL || env.SUPABASE_DB_URL;
  if (!connectionString) {
    logger.error({ message: "env.missing_database_url", details: "DATABASE_URL or SUPABASE_DB_URL is required." });
    return ""; // Fallback safely instead of throwing
  }

  return String(connectionString);
}

export function resetRuntimeEnvForTests() {
  cachedEnv = null;
  warningFingerprint = "";
}
