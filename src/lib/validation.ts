import { z } from "zod";

export const phoneSchema = z.string()
  .trim()
  .regex(/^\+[1-9]\d{7,14}$/, "Utiliser le format international, par exemple +229XXXXXXXX");

export const registerSchema = z.object({
  whatsappName: z.string().trim().min(2).max(80),
  phone: phoneSchema,
  password: z.string().min(12).max(128),
  otp: z.string().regex(/^[A-Z0-9]{8}$/)
});

export const loginSchema = z.object({
  phone: phoneSchema,
  password: z.string().min(1).max(128)
});

export const createOtpSchema = z.object({
  phone: phoneSchema
});
