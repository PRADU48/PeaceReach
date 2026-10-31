// Payment Gateway: Razorpay integration for subscriptions

import crypto from 'crypto';

export interface RazorpayOrderOptions {
  amount: number; // in smallest currency unit (paise/cents)
  currency?: string | undefined;
  receipt?: string | undefined;
  notes?: Record<string, string> | undefined;
  description?: string | undefined;
}

export interface RazorpayOrderResponse {
  id: string;
  entity: string;
  amount: number;
  amount_paid: number;
  amount_due: number;
  currency: string;
  receipt: string;
  status: string;
  attempts: number;
  notes: Record<string, string>;
  created_at: number;
}

export interface RazorpayPaymentResponse {
  id: string;
  entity: string;
  amount: number;
  currency: string;
  status: string;
  method: string;
  order_id: string;
  signature?: string | undefined;
  notes?: Record<string, string> | undefined;
  created_at: number;
}

/**
 * Create a Razorpay order
 */
export async function createRazorpayOrder(
  options: RazorpayOrderOptions
): Promise<RazorpayOrderResponse> {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret) {
    throw new Error('Razorpay credentials not configured');
  }

  const orderBody = {
    amount: options.amount,
    currency: options.currency || 'USD',
    receipt: options.receipt || undefined,
    notes: options.notes || undefined,
    description: options.description || undefined,
    payment_capture: 1, // Auto-capture payments
  };

  const response = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization:
        'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64'),
    },
    body: JSON.stringify(orderBody),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(`Razorpay API Error: ${error.description || error.error}`);
  }

  return response.json();
}

/**
 * Fetch payment details from Razorpay
 */
export async function getRazorpayPayment(
  paymentId: string
): Promise<RazorpayPaymentResponse> {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret) {
    throw new Error('Razorpay credentials not configured');
  }

  const response = await fetch(
    `https://api.razorpay.com/v1/payments/${paymentId}`,
    {
      headers: {
        Authorization:
          'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64'),
      },
    }
  );

  if (!response.ok) {
    const error = await response.json();
    throw new Error(`Razorpay API Error: ${error.description || error.error}`);
  }

  return response.json();
}

/**
 * Verify Razorpay payment signature
 */
export function verifyPaymentSignature(
  orderId: string,
  paymentId: string,
  signature: string
): boolean {
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (!keySecret) {
    throw new Error('Razorpay key secret not configured');
  }

  const message = `${orderId}|${paymentId}`;
  const hmac = crypto.createHmac('sha256', keySecret);
  hmac.update(message);
  const computedSignature = hmac.digest('hex');

  return computedSignature === signature;
}

/**
 * Refund a Razorpay payment
 */
export async function refundRazorpayPayment(
  paymentId: string,
  amount?: number,
  notes?: Record<string, string>
): Promise<{ id: string; status: string }> {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret) {
    throw new Error('Razorpay credentials not configured');
  }

  const refundBody: Record<string, unknown> = {};
  if (amount) refundBody.amount = amount;
  if (notes) refundBody.notes = notes;

  const response = await fetch(
    `https://api.razorpay.com/v1/payments/${paymentId}/refund`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization:
          'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64'),
      },
      body: JSON.stringify(refundBody),
    }
  );

  if (!response.ok) {
    const error = await response.json();
    throw new Error(`Razorpay API Error: ${error.description || error.error}`);
  }

  return response.json();
}
