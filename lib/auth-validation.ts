import { z } from "zod";

export const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  acceptedTerms: z.literal(true),
  acceptedPrivacy: z.literal(true),
  termsVersion: z.string().min(1),
  privacyVersion: z.string().min(1),
  legalVersion: z.string().min(1),
  captchaToken: z.string().min(1).optional(),
  honeypot: z.string().max(0, { message: "Spam check failed. Please ensure the hidden fields are empty." }).optional(),
  startedAt: z.number().int().positive().optional()
});
