/**
 * Shared Type Definitions for PaceReach
 * Hardened types to clean up ESLint warnings and improve type inference.
 */

// --- Database Rows ---

export interface UserRow {
  id: string;
  email: string;
  passwordHash: string | null;
  currentPlanId: string | null;
  subscriptionStatus: string | null;
  subscriptionExpiresAt: Date | string | null;
  createdAt: Date | string | null;
  // Account Lifecycle
  accountStatus?: string;
  disabledAt?: Date | string | null;
  deletedAt?: Date | string | null;
  deletionReason?: string | null;
  // Mock/Fallback properties
  legalAcceptanceState?: string | null;
  legalVersion?: string | null;
  termsAcceptedAt?: Date | string | null;
  privacyAcceptedAt?: Date | string | null;
  trialActive?: boolean | null;
  trialStartedAt?: Date | string | null;
  promoCodeUsed?: string | null;
  promoCodeUsedAt?: Date | string | null;
}

export interface SmtpAccountRow {
  id: string;
  userId: string;
  host: string;
  port: number;
  username: string;
  encryptedPassword: string;
  fromEmail: string;
  secure: boolean;
  createdAt: Date | string | null;
  updatedAt: Date | string | null;
}

export interface CampaignRow {
  id: string;
  userId: string;
  name: string;
  subject: string;
  message: string;
  status: string;
  scheduledAt: Date | string | null;
  createdAt: Date | string | null;
  updatedAt: Date | string | null;
}

export interface RecipientRow {
  id: string;
  campaignId: string;
  email: string;
  name: string | null;
  company: string | null;
  status: string;
  createdAt: Date | string | null;
}

export interface UsageEventRow {
  id: string;
  userId: string;
  campaignId: string | null;
  recipientId: string | null;
  step: number | null;
  eventType: string;
  createdAt: Date | string;
}

export interface TemplateRow {
  id: string;
  userId: string;
  name: string;
  subject: string | null;
  body: string | null;
  createdAt: Date | string | null;
  // Mock/Fallback properties
  message?: string | null;
  isDefault?: boolean | null;
  updatedAt?: Date | string | null;
}

export interface SystemEventRow {
  id: string;
  eventType: string;
  userId: string | null;
  metadata: string | null;
  createdAt: Date | string;
}

export interface EmailJobRow {
  id: string;
  userId: string;
  campaignId: string;
  recipientId: string;
  step: number;
  subjectSnapshot: string;
  messageSnapshot: string;
  sendAt: Date | string;
  status: string;
  attempts: number;
  sentAt?: Date | string | null;
  providerId?: string | null;
  error?: string | null;
  createdAt?: Date | string | null;
  updatedAt?: Date | string | null;
}

export interface EmailLogRow {
  id: string;
  userId: string;
  campaignId: string;
  recipientId: string | null;
  step: number;
  toEmail: string;
  subject: string;
  status: string;
  providerId: string | null;
  error: string | null;
  deliveryStatus: string | null;
  createdAt: Date | string;
  updatedAt: Date | string | null;
}

// --- Billing Entities ---

export interface BillingSubscriptionRow {
  id: string;
  userId: string;
  currentPlanId: string;
  billingCycle: string;
  internalOrderId: string | null;
  status: string;
  providerSubscriptionId?: string | null;
  currentPeriodStart?: Date | string | null;
  currentPeriodEnd?: Date | string | null;
  renewalDate?: Date | string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface BillingOrderRow {
  id: string;
  userId: string;
  planId: string;
  billingCycle: string;
  amount: number;
  currency: string;
  status: string;
  kind: string;
  providerOrderId?: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface BillingPaymentRow {
  id: string;
  subscriptionId: string;
  internalOrderId: string;
  providerPaymentId: string;
  amount: number;
  currency: string;
  status: string;
  method: string;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface BillingInvoiceRow {
  id: string;
  subscriptionId: string;
  internalOrderId: string;
  providerPaymentId: string;
  amountDue: number;
  amountPaid: number;
  currency: string;
  status: string;
  billingReason: string;
  dueAt: Date | string;
  paidAt: Date | string | null;
  attemptCount: number;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface BillingWebhookEventRow {
  id: string;
  provider: string;
  eventType: string;
  providerEventId: string;
  idempotencyKey: string;
  requestId: string | null;
  payload: Record<string, unknown>;
  receivedAt: Date | string;
  updatedAt: Date | string;
}

export interface WebhookProcessingStateRow {
  id: string;
  eventId: string;
  status: string;
  lockedAt: Date | string | null;
  attemptCount: number;
  nextAttemptAt: Date | string | null;
  createdAt: Date | string;
}

export interface PaymentSessionRow {
  id: string;
  userId: string;
  planId: string | null;
  amount: number;
  currency: string;
  status: string;
  razorpayOrderId: string;
  expiresAt: Date | string;
  createdAt: Date | string | null;
  updatedAt: Date | string | null;
}

export interface PaymentRow {
  id: string;
  userId: string;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  razorpaySignature: string | null;
  planId: string | null;
  amount: number;
  currency: string;
  status: string;
  method: string | null;
  notes: string | null;
  error: string | null;
  createdAt: Date | string | null;
  updatedAt: Date | string | null;
}

// --- Telemetry Payloads ---

export interface TelemetryEventPayload {
  eventType: string;
  userId?: string | null;
  metadata?: Record<string, unknown>;
  timestamp?: string;
}

export interface MetricPayload {
  category: string;
  name: string;
  metricType: "counter" | "gauge" | "histogram";
  value: number;
  tags?: Record<string, string>;
}

// --- API Responses ---

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}
