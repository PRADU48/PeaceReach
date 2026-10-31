import { EmailProviderAdapter, EmailPayload, SendResult } from "./interface";
import { sendMailWithSmtp } from "@/lib/mailer";

export class SmtpAdapter implements EmailProviderAdapter {
  async send(payload: EmailPayload, credentials: any): Promise<SendResult> {
    try {
      const providerMessageId = await sendMailWithSmtp({
        smtp: {
          userId: credentials.userId || "adapter",
          host: credentials.host,
          port: Number(credentials.port),
          secure: credentials.secure === true || credentials.secure === "true",
          username: credentials.username,
          encryptedPassword: credentials.encryptedPassword,
          fromEmail: payload.from,
        },
        to: payload.to,
        subject: payload.subject,
        text: payload.body,
        unsubscribeUrl: payload.unsubscribeUrl,
      });

      if (!providerMessageId) {
        return {
          success: false,
          errorMessage: "Failed to send email. SMTP transporter returned empty message ID.",
        };
      }

      return {
        success: true,
        providerMessageId,
      };
    } catch (err: any) {
      const errMsg = err.message || String(err);
      const errLower = errMsg.toLowerCase();
      
      // Determine if error is authentication-related (permanent for this account config)
      const isPermanent = errLower.includes("auth") || 
                          errLower.includes("credential") || 
                          errLower.includes("535") ||
                          errLower.includes("username and password not accepted");

      return {
        success: false,
        errorMessage: errMsg,
        bounceType: isPermanent ? "permanent" : "transient",
        errorDetails: err,
      };
    }
  }
}
