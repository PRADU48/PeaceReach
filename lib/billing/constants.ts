export const SUBSCRIPTION_STATUSES = {
  PENDING: "PENDING",
  ACTIVE: "ACTIVE",
  TRIALING: "TRIALING",
  PAST_DUE: "PAST_DUE",
  CANCELLED: "CANCELLED",
  EXPIRED: "EXPIRED"
} as const;

export const BILLING_PAYMENT_STATUSES = {
  PENDING: "PENDING",
  AUTHORIZED: "AUTHORIZED",
  CAPTURED: "CAPTURED",
  FAILED: "FAILED",
  REFUNDED: "REFUNDED",
  DISPUTED: "DISPUTED"
} as const;

export const BILLING_INVOICE_STATUSES = {
  OPEN: "OPEN",
  PAID: "PAID",
  FAILED: "FAILED",
  VOID: "VOID"
} as const;

export const BILLING_ORDER_STATUSES = {
  PENDING: "PENDING",
  REQUIRES_ACTION: "REQUIRES_ACTION",
  ACTIVE: "ACTIVE",
  FAILED: "FAILED",
  CANCELLED: "CANCELLED"
} as const;

export const BILLING_ORDER_KINDS = {
  SUBSCRIPTION_CREATE: "SUBSCRIPTION_CREATE",
  SUBSCRIPTION_UPGRADE: "SUBSCRIPTION_UPGRADE",
  SUBSCRIPTION_DOWNGRADE: "SUBSCRIPTION_DOWNGRADE",
  SUBSCRIPTION_RENEWAL: "SUBSCRIPTION_RENEWAL"
} as const;

/** Durable WebhookProcessingState statuses (Section 1) */
export const WEBHOOK_PROCESSING_STATUSES = {
  PENDING: "PENDING",
  CLAIMED: "CLAIMED",
  APPLIED: "APPLIED",
  FAILED: "FAILED",
  DEAD: "DEAD"
} as const;

/** TransactionalEmailOutbox statuses (Section 5) */
export const EMAIL_OUTBOX_STATUSES = {
  PENDING: "PENDING",
  SENDING: "SENDING",
  SENT: "SENT",
  FAILED: "FAILED",
  DEAD: "DEAD"
} as const;

export const USER_ROLES = {
  SUPER_ADMIN: "SUPER_ADMIN",
  ADMIN: "ADMIN",
  SUPPORT: "SUPPORT",
  USER: "USER"
} as const;

export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[keyof typeof SUBSCRIPTION_STATUSES];
export type BillingPaymentStatus = (typeof BILLING_PAYMENT_STATUSES)[keyof typeof BILLING_PAYMENT_STATUSES];
export type BillingInvoiceStatus = (typeof BILLING_INVOICE_STATUSES)[keyof typeof BILLING_INVOICE_STATUSES];
export type BillingOrderStatus = (typeof BILLING_ORDER_STATUSES)[keyof typeof BILLING_ORDER_STATUSES];
export type BillingOrderKind = (typeof BILLING_ORDER_KINDS)[keyof typeof BILLING_ORDER_KINDS];
export type WebhookProcessingStatus =
  (typeof WEBHOOK_PROCESSING_STATUSES)[keyof typeof WEBHOOK_PROCESSING_STATUSES];
export type UserRole = (typeof USER_ROLES)[keyof typeof USER_ROLES];
export type BillingCycle = "monthly" | "yearly";

export const BILLING_WEBHOOK_MAX_ATTEMPTS = 8;
