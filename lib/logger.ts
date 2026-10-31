// Global production-safe error handling system
type LogMeta = Record<string, unknown>;
type LogLevel = "info" | "warn" | "error" | "debug";

const REDACTED = "[REDACTED]";
const SENSITIVE_KEY_PATTERN = /(password|secret|token|signature|authorization|cookie|apikey|api_key)/i;

export type StructuredLog = {
  message: string;
  route?: string;
  userId?: string;
  requestId?: string;
  stack?: string;
  [key: string]: unknown;
};

function serializeError(error: unknown) {
  if (!(error instanceof Error)) {
    return error;
  }
  return {
    name: error.name,
    message: error.message,
    stack: error.stack
  };
}

function redactValue(key: string, value: unknown): unknown {
  if (SENSITIVE_KEY_PATTERN.test(key)) {
    return REDACTED;
  }
  if (Array.isArray(value)) {
    return value.map((entry) => redactValue(key, entry));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([childKey, childValue]) => [childKey, redactValue(childKey, childValue)])
    );
  }
  if (typeof value === "string" && /bearer\s+[a-z0-9._-]+/i.test(value)) {
    return REDACTED;
  }
  return value;
}

function normalizeMeta(meta: LogMeta = {}) {
  return Object.fromEntries(
    Object.entries(meta).map(([key, value]) => [key, redactValue(key, key === "error" ? serializeError(value) : value)])
  );
}

function write(level: LogLevel, messageOrStruct: string | StructuredLog, meta: LogMeta = {}) {
  let message = "";
  let structuredData: LogMeta = { ...meta };

  if (typeof messageOrStruct === "string") {
    message = messageOrStruct;
  } else {
    message = messageOrStruct.message;
    const { message: _msg, ...rest } = messageOrStruct;
    structuredData = { ...structuredData, ...rest };
  }

  // In production, conditionally remove stack traces unless critical
  if (process.env.NODE_ENV === "production" && level !== "error" && structuredData.stack) {
    delete structuredData.stack;
  }

  const payload = JSON.stringify({
    level,
    message,
    timestamp: new Date().toISOString(),
    ...normalizeMeta(structuredData)
  });

  if (level === "info") console.log(payload);
  if (level === "warn") console.warn(payload);
  if (level === "error") console.error(payload);
  if (level === "debug" && process.env.NODE_ENV !== "production") console.debug(payload);
}

function child(defaultMeta: LogMeta) {
  return {
    info: (msg: string | StructuredLog, meta: LogMeta = {}) => write("info", msg, { ...defaultMeta, ...meta }),
    warn: (msg: string | StructuredLog, meta: LogMeta = {}) => write("warn", msg, { ...defaultMeta, ...meta }),
    error: (msg: string | StructuredLog, meta: LogMeta = {}) => write("error", msg, { ...defaultMeta, ...meta }),
    debug: (msg: string | StructuredLog, meta: LogMeta = {}) => write("debug", msg, { ...defaultMeta, ...meta }),
    child: (meta: LogMeta = {}) => child({ ...defaultMeta, ...meta })
  };
}

export const logger = child({});
