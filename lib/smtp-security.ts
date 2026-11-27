import { lookup as dnsLookup } from "node:dns/promises";
import net from "node:net";

export const ALLOWED_SMTP_PORTS = new Set([25, 465, 587, 2525]);

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata.goog",
  "169.254.169.254",
  "100.100.100.200"
]);

const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa", ".lan"];

export type ResolvedSmtpTarget = {
  host: string;
  port: number;
  resolvedIp: string;
  family: 4 | 6;
};

export type DnsLookupFn = (
  hostname: string
) => Promise<Array<{ address: string; family: number }>>;

function parseIpv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) return null;
    value = (value << 8) | octet;
  }
  return value >>> 0;
}

function inIpv4Cidr(ipInt: number, base: string, prefixLen: number): boolean {
  const baseInt = parseIpv4ToInt(base);
  if (baseInt === null) return false;
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

export function isBlockedIpv4(ip: string): boolean {
  const ipInt = parseIpv4ToInt(ip);
  if (ipInt === null) return true;

  return (
    inIpv4Cidr(ipInt, "0.0.0.0", 8) || // "This" network
    inIpv4Cidr(ipInt, "10.0.0.0", 8) || // Private RFC1918
    inIpv4Cidr(ipInt, "100.64.0.0", 10) || // CGNAT RFC6598
    inIpv4Cidr(ipInt, "127.0.0.0", 8) || // Loopback
    inIpv4Cidr(ipInt, "169.254.0.0", 16) || // Link-local & cloud metadata
    inIpv4Cidr(ipInt, "172.16.0.0", 12) || // Private RFC1918
    inIpv4Cidr(ipInt, "192.0.0.0", 24) || // IETF protocol assignments
    inIpv4Cidr(ipInt, "192.0.2.0", 24) || // TEST-NET-1
    inIpv4Cidr(ipInt, "192.168.0.0", 16) || // Private RFC1918
    inIpv4Cidr(ipInt, "198.18.0.0", 15) || // Benchmarking
    inIpv4Cidr(ipInt, "198.51.100.0", 24) || // TEST-NET-2
    inIpv4Cidr(ipInt, "203.0.113.0", 24) || // TEST-NET-3
    inIpv4Cidr(ipInt, "224.0.0.0", 4) || // Multicast
    inIpv4Cidr(ipInt, "240.0.0.0", 4) // Reserved / broadcast
  );
}

export function isBlockedIpv6(ip: string): boolean {
  const normalized = ip.split("%")[0]?.trim().toLowerCase() ?? "";
  if (!normalized) return true;

  if (normalized === "::" || normalized === "::1") return true;

  // IPv4-mapped or IPv4-compatible IPv6 (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
  const v4MappedMatch = normalized.match(/^::(?:ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (v4MappedMatch?.[1]) {
    return isBlockedIpv4(v4MappedMatch[1]);
  }
  const v4HexMappedMatch = normalized.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (v4HexMappedMatch?.[1] && v4HexMappedMatch?.[2]) {
    const hi = parseInt(v4HexMappedMatch[1], 16);
    const lo = parseInt(v4HexMappedMatch[2], 16);
    const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    return isBlockedIpv4(ipv4);
  }

  // Unique local addresses fc00::/7 (fc00..fdff)
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
  // Link-local fe80::/10 (fe80..febf)
  if (/^fe[89ab][0-9a-f]:/.test(normalized) || /^fe[89ab][0-9a-f]$/.test(normalized)) return true;
  // Multicast ff00::/8
  if (normalized.startsWith("ff")) return true;
  // Documentation 2001:db8::/32
  if (normalized.startsWith("2001:db8:")) return true;

  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, "").trim();
  const ipVersion = net.isIP(clean);
  if (ipVersion === 4) return isBlockedIpv4(clean);
  if (ipVersion === 6) return isBlockedIpv6(clean);
  return true;
}

export function isValidSmtpHostnameSyntax(host: string): boolean {
  if (!host || host.length > 255) return false;

  const cleanIp = host.replace(/^\[|\]$/g, "");
  if (net.isIP(cleanIp) !== 0) {
    return true;
  }

  if (/[\s@/:?#\\]/.test(host)) return false;

  // Standard DNS hostname check
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(host)) {
    return false;
  }

  return true;
}

export function isDevTestSimulationHost(host: string): boolean {
  if (process.env.NODE_ENV === "production") return false;
  const normalized = host.trim().toLowerCase();
  return normalized.endsWith(".test") || normalized.endsWith(".example");
}

export async function validateAndResolveSmtpTarget(
  rawHost: string,
  port: number,
  options?: { lookupFn?: DnsLookupFn }
): Promise<ResolvedSmtpTarget> {
  const host = rawHost.trim().toLowerCase();

  if (!Number.isInteger(port) || !ALLOWED_SMTP_PORTS.has(port)) {
    throw new Error("Unsupported SMTP port. Use 25, 465, 587, or 2525.");
  }

  if (!isValidSmtpHostnameSyntax(host)) {
    throw new Error("Invalid SMTP hostname.");
  }

  if (
    BLOCKED_HOSTNAMES.has(host) ||
    BLOCKED_SUFFIXES.some((suffix) => host.endsWith(suffix))
  ) {
    throw new Error("SMTP host is not permitted.");
  }

  const cleanIp = host.replace(/^\[|\]$/g, "");
  const literalVersion = net.isIP(cleanIp);
  if (literalVersion !== 0) {
    if (isBlockedIpAddress(cleanIp)) {
      throw new Error("SMTP host IP address is not permitted.");
    }
    return {
      host,
      port,
      resolvedIp: cleanIp,
      family: literalVersion as 4 | 6
    };
  }

  if (isDevTestSimulationHost(host)) {
    return {
      host,
      port,
      resolvedIp: "198.51.100.1",
      family: 4
    };
  }

  const lookup = options?.lookupFn ?? ((h: string) => dnsLookup(h, { all: true }));
  let records: Array<{ address: string; family: number }>;
  try {
    records = await lookup(host);
  } catch {
    throw new Error("Unable to resolve SMTP hostname.");
  }

  if (!records || records.length === 0) {
    throw new Error("Unable to resolve SMTP hostname.");
  }

  for (const record of records) {
    if (isBlockedIpAddress(record.address)) {
      throw new Error("SMTP host resolved to a restricted network address.");
    }
  }

  const preferred = records.find((r) => r.family === 4) ?? records[0]!;
  return {
    host,
    port,
    resolvedIp: preferred.address,
    family: (preferred.family === 6 ? 6 : 4)
  };
}
