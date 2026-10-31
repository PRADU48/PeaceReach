import { EmailProviderAdapter, EmailPayload, SendResult } from "./interface";
import { decryptValue } from "@/lib/crypto";

export class ResendAdapter implements EmailProviderAdapter {
  async send(payload: EmailPayload, credentials: any): Promise<SendResult> {
    try {
      // Credentials should contain encryptedApiKey or apiKey
      let apiKey = credentials.apiKey || credentials.encryptedApiKey;
      if (!apiKey) {
        return {
          success: false,
          errorMessage: "API key is missing in Resend provider credentials.",
        };
      }

      // Decrypt if it appears encrypted (typically starts with hex or matches pattern, but we can try-catch decrypt)
      try {
        apiKey = decryptValue(apiKey);
      } catch (_err) {
        // Fallback: If decryption fails, assume it's plaintext
      }

      const headers: Record<string, string> = {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      };

      const resendHeaders: Record<string, string> = {};
      if (payload.unsubscribeUrl) {
        resendHeaders["List-Unsubscribe"] = `<${payload.unsubscribeUrl}>`;
        resendHeaders["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
      }

      // Add any custom headers
      if (payload.headers) {
        Object.assign(resendHeaders, payload.headers);
      }

      const requestBody = {
        from: payload.from,
        to: [payload.to],
        subject: payload.subject,
        text: payload.body,
        html: payload.html || undefined,
        headers: Object.keys(resendHeaders).length > 0 ? resendHeaders : undefined,
      };

      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers,
        body: JSON.stringify(requestBody),
      });

      const responseText = await response.text();
      let responseData: any = {};
      try {
        responseData = JSON.parse(responseText);
      } catch {
        // Failed to parse response JSON
      }

      if (!response.ok) {
        const errorMsg = responseData?.message || responseText || `HTTP error ${response.status}`;
        
        // Permanent block or signature errors: 401 Unauthorized or 403 Forbidden or specific Resend codes
        const isPermanent = response.status === 401 || response.status === 403 || 
                            errorMsg.toLowerCase().includes("validation") ||
                            errorMsg.toLowerCase().includes("restricted");

        return {
          success: false,
          errorMessage: `Resend API Error: ${errorMsg}`,
          bounceType: isPermanent ? "permanent" : "transient",
          errorDetails: responseData,
        };
      }

      // Resend returns { id: "..." }
      if (!responseData.id) {
        return {
          success: false,
          errorMessage: "Resend response was successful but did not return a message ID.",
          errorDetails: responseData,
        };
      }

      return {
        success: true,
        providerMessageId: responseData.id,
      };
    } catch (err: any) {
      return {
        success: false,
        errorMessage: err.message || String(err),
        bounceType: "transient",
        errorDetails: err,
      };
    }
  }
}
