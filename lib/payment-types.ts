/**
 * Razorpay Payment System Types
 */

export type PaymentStatus =
  | "PENDING"
  | "AUTHORIZED"
  | "CAPTURED"
  | "FAILED"
  | "REFUNDED"
  | "DISPUTED";
export type PaymentMethod = "card" | "netbanking" | "upi" | "wallet" | "emandate" | "emandate_recurring" | string;
export type CurrencyCode = "INR" | "USD";

// API Request Types
export interface CreateOrderRequest {
  amount: number;
  currency?: CurrencyCode | undefined;
  description?: string | undefined;
  receipt?: string | undefined;
}

export interface VerifyPaymentRequest {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

// API Response Types
export interface CreateOrderResponse {
  id: string;
  amount: number;
  currency: CurrencyCode;
  key_id: string;
  order_id: string;
}

export interface VerifyPaymentResponse {
  success: boolean;
  payment: {
    id: string;
    amount: number;
    currency: CurrencyCode;
    status: PaymentStatus;
    method?: PaymentMethod;
  };
}

export interface PaymentHistoryResponse {
  success: boolean;
  payments: PaymentRecord[];
  total: number;
}

export interface PaymentRecord {
  id: string;
  razorpayOrderId: string;
  razorpayPaymentId: string | null;
  amount: number;
  currency: CurrencyCode;
  status: PaymentStatus;
  method?: PaymentMethod | undefined;
  error?: string | null | undefined;
  displayAmount: string;
  createdAt: Date;
  updatedAt: Date;
}

// Razorpay API Types
export interface RazorpayOrder {
  id: string;
  entity: string;
  amount: number;
  amount_paid: number;
  amount_due: number;
  currency: CurrencyCode;
  receipt?: string | undefined;
  status: "created" | "paid" | "expired";
  attempts: number;
  notes: Record<string, string>;
  created_at: number;
}

export interface RazorpayPayment {
  id: string;
  entity: string;
  amount: number;
  currency: CurrencyCode;
  status: "authorized" | "captured" | "refunded" | "failed" | "processing";
  method: PaymentMethod;
  order_id: string;
  email?: string | undefined;
  contact?: string | undefined;
  error_code?: string | undefined;
  error_description?: string | undefined;
  acquirer_data?: Record<string, string> | undefined;
  notes?: Record<string, string> | undefined;
  created_at: number;
}

export interface RazorpayWebhookPayload {
  event: string;
  created_at: number;
  payload: {
    payment?: {
      entity: RazorpayPayment;
    };
    order?: {
      entity: RazorpayOrder;
    };
  };
}

// Error Types
export class PaymentError extends Error {
  constructor(
    message: string,
    public code: string,
    public statusCode: number
  ) {
    super(message);
    this.name = "PaymentError";
  }
}

export class RazorpayError extends PaymentError {
  constructor(message: string, statusCode: number = 502) {
    super(message, "RAZORPAY_ERROR", statusCode);
    this.name = "RazorpayError";
  }
}

export class PaymentVerificationError extends PaymentError {
  constructor(message: string) {
    super(message, "VERIFICATION_FAILED", 400);
    this.name = "PaymentVerificationError";
  }
}

// Checkout Options
export interface RazorpayCheckoutOptions {
  key: string;
  amount: number;
  currency: CurrencyCode;
  order_id: string;
  name: string;
  description: string;
  handler: (response: RazorpayCheckoutResponse) => void;
  prefill?: {
            contact?: string;
            email?: string;
            name?: string;
          } | undefined;
  theme?: {
            color?: string;
          } | undefined;
  modal?: {
            onclosed?: () => void;
          } | undefined;
}

export interface RazorpayCheckoutResponse {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

// Database Model Types
export interface PaymentSessionModel {
  id: string;
  userId: string;
  razorpayOrderId: string;
  amount: number;
  currency: CurrencyCode;
  status: PaymentStatus;
  createdAt: Date;
  expiresAt: Date;
}

export interface PaymentModel {
  id: string;
  userId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string | null;
  razorpaySignature: string | null;
  amount: number;
  currency: CurrencyCode;
  status: PaymentStatus;
  method: PaymentMethod | null;
  description?: string | null | undefined;
  notes?: string | null | undefined;
  receipt?: string | null | undefined;
  error?: string | null | undefined;
  createdAt: Date;
  updatedAt: Date;
}
