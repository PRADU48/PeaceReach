export type ParsedRecipient = {
  email: string;
  name?: string | undefined;
  company?: string | undefined;
};

export type ParsedRecipientsResult = {
  recipients: ParsedRecipient[];
  invalidRows: number;
  duplicateRows: number;
  totalRows: number;
};

function normalizeLine(line: string) {
  return line.trim().replace(/\r/g, "");
}

function parseCsvRow(row: string) {
  const values: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < row.length; i += 1) {
    const char = row[i];

    if (char === '"') {
      const next = row[i + 1];
      if (inQuotes && next === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === "," && !inQuotes) {
      values.push(current.trim());
      current = "";
      continue;
    }

    current += char;
  }

  values.push(current.trim());
  return values;
}

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// Recipients: Email list parsing and validation

export function parseRecipients(raw: string) {
  return parseRecipientsWithValidation(raw).recipients;
}

export function parseRecipientsWithValidation(raw: string): ParsedRecipientsResult {
  const lines = raw
    .split("\n")
    .map(normalizeLine)
    .filter(Boolean);

  if (lines.length === 0) {
    return {
      recipients: [],
      invalidRows: 0,
      duplicateRows: 0,
      totalRows: 0
    };
  }

  const firstRow = parseCsvRow(lines[0] || "").map((item) => item.toLowerCase());
  const hasHeader = firstRow.includes("email");

  const startIndex = hasHeader ? 1 : 0;
  const recipients = new Map<string, ParsedRecipient>();
  let invalidRows = 0;
  let duplicateRows = 0;

  for (let i = startIndex; i < lines.length; i += 1) {
    const cols = parseCsvRow(lines[i] || "");
    if (cols.length === 0) {
      continue;
    }

    const email = (cols[0] || "").toLowerCase();
    if (!isValidEmail(email)) {
      invalidRows += 1;
      continue;
    }

    const name = cols[1] || undefined;
    const company = cols[2] || undefined;

    if (recipients.has(email)) {
      duplicateRows += 1;
      continue;
    }

    recipients.set(email, { email, name, company });
  }

  return {
    recipients: Array.from(recipients.values()),
    invalidRows,
    duplicateRows,
    totalRows: Math.max(0, lines.length - startIndex)
  };
}
