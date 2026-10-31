import { randomUUID } from "crypto";

export function createCanonicalOrderId() {
  return `ord_${randomUUID().replace(/-/g, "")}`;
}

export function createBillingEntityId(prefix: "sub" | "inv" | "pay" | "wh" | "audit" | "role") {
  return `${prefix}_${randomUUID().replace(/-/g, "")}`;
}
