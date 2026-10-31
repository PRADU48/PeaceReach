export interface EmailPayload {
  to: string;
  from: string;
  subject: string;
  body: string; // Plaintext representation
  html?: string; // Optional HTML payload
  unsubscribeUrl?: string; // List-unsubscribe link
  headers?: Record<string, string>; // Optional headers
}

export interface SendResult {
  success: boolean;
  providerMessageId?: string;
  errorMessage?: string;
  bounceType?: "permanent" | "transient";
  errorDetails?: any;
}

export interface EmailProviderAdapter {
  send(payload: EmailPayload, credentials: any): Promise<SendResult>;
}
