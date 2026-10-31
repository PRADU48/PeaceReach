import { EmailProviderAdapter } from "./interface";
import { SmtpAdapter } from "./smtp";
import { ResendAdapter } from "./resend";

/**
 * Resolves the appropriate EmailProviderAdapter implementation based on the provider identifier.
 */
export function getEmailAdapter(provider: string): EmailProviderAdapter {
  const normalizedProvider = provider.toLowerCase().trim();

  switch (normalizedProvider) {
    case "smtp":
      return new SmtpAdapter();
    case "resend":
      return new ResendAdapter();
    case "sendgrid":
    case "mailgun":
      // Structure-ready: placeholders for other adapters
      throw new Error(`Email provider adapter for '${provider}' is not fully implemented yet.`);
    default:
      throw new Error(`Unsupported email provider: '${provider}'`);
  }
}
