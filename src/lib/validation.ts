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

/**
 * `identifier` is the current login field. `phone` remains temporarily accepted
 * for older clients. The route deliberately hides validation details behind the
 * same generic 401 response as every other invalid credential pair.
 */
export const loginSchema = z.object({
  identifier: z.string().trim().min(1).max(32).optional(),
  phone: z.string().trim().min(1).max(32).optional(),
  password: z.string().min(1).max(128)
}).refine(
  value => Boolean(value.identifier) !== Boolean(value.phone),
  "Un seul identifiant doit être fourni."
);

export const createOtpSchema = z.object({
  phone: phoneSchema
});
