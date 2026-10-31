export class TimezoneValidationError extends Error {
  code = "INVALID_TIMEZONE";
  input: unknown;

  constructor(message: string, input: unknown) {
    super(message);
    this.name = "TimezoneValidationError";
    this.input = input;
  }
}

export function isTimezoneValidationError(error: unknown): error is TimezoneValidationError {
  return error instanceof TimezoneValidationError || (error instanceof Error && error.name === "TimezoneValidationError");
}

type NormalizeTimezoneResult = {
  normalized: string;
  source: "iana" | "offset" | "utc";
};

const GMT_OFFSET_PATTERN = /^(?:gmt|utc)\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?$/i;
const OFFSET_PATTERN = /^([+-])\s*(\d{1,2})(?::?(\d{2}))$/;
const SIGNED_HOURS_PATTERN = /^([+-])\s*(\d{1,2})$/;
const UTC_CANONICAL = new Set(["utc", "z", "gmt"]);

function normalizeOffsetParts(sign: string, rawHours: string, rawMinutes: string | undefined) {
  const hours = Number(rawHours);
  const minutes = Number(rawMinutes ?? "0");

  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours > 14 || minutes > 59) {
    return null;
  }

  if (hours === 14 && minutes !== 0) {
    return null;
  }

  return `${sign}${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function canonicalizeOffset(input: string) {
  const trimmed = input.trim().toLowerCase().replace(/\s+/g, "");
  const gmt = trimmed.match(GMT_OFFSET_PATTERN);
  if (gmt) {
    return normalizeOffsetParts(gmt[1]!, gmt[2]!, gmt[3]);
  }

  const plain = trimmed.match(OFFSET_PATTERN);
  if (plain) {
    return normalizeOffsetParts(plain[1]!, plain[2]!, plain[3]!);
  }

  const signedHours = trimmed.match(SIGNED_HOURS_PATTERN);
  if (signedHours) {
    return normalizeOffsetParts(signedHours[1]!, signedHours[2]!, "0");
  }

  return null;
}

export function isValidTimezone(input: unknown) {
  try {
    normalizeTimezone(input);
    return true;
  } catch {
    return false;
  }
}

export function normalizeTimezone(input: unknown): NormalizeTimezoneResult {
  if (typeof input !== "string") {
    throw new TimezoneValidationError("Timezone must be a string.", input);
  }

  const trimmed = input.trim();
  if (!trimmed) {
    throw new TimezoneValidationError("Timezone cannot be empty.", input);
  }

  const lower = trimmed.toLowerCase();
  if (UTC_CANONICAL.has(lower)) {
    return { normalized: "UTC", source: "utc" };
  }

  try {
    Intl.DateTimeFormat("en-US", { timeZone: trimmed }).format();
    return { normalized: trimmed, source: "iana" };
  } catch {
    // Keep falling through for offset normalization.
  }

  const offset = canonicalizeOffset(trimmed);
  if (offset) {
    return { normalized: offset, source: "offset" };
  }

  throw new TimezoneValidationError("Timezone must be a valid IANA timezone or UTC offset.", input);
}

function toIsoDateString(input: unknown, field: string, allowNull = false) {
  if (input === null || input === undefined) {
    if (allowNull) {
      return null;
    }
    throw new TimezoneValidationError(`${field} is required.`, input);
  }

  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) {
      throw new TimezoneValidationError(`${field} must be a valid date.`, input);
    }
    return input.toISOString();
  }

  if (typeof input === "number") {
    const fromEpoch = new Date(input);
    if (Number.isNaN(fromEpoch.getTime())) {
      throw new TimezoneValidationError(`${field} must be a valid date.`, input);
    }
    return fromEpoch.toISOString();
  }

  if (typeof input === "string") {
    const value = input.trim();
    if (!value) {
      if (allowNull) {
        return null;
      }
      throw new TimezoneValidationError(`${field} cannot be empty.`, input);
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      throw new TimezoneValidationError(`${field} must be a valid date.`, input);
    }
    return parsed.toISOString();
  }

  throw new TimezoneValidationError(`${field} must be a valid date.`, input);
}

export function normalizeDateForTimestampColumn(input: unknown, field: string) {
  return toIsoDateString(input, field, false) as string;
}

export function normalizeNullableDateForTimestampColumn(input: unknown, field: string) {
  return toIsoDateString(input, field, true);
}
