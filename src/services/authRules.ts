import { z } from "zod";

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters.")
  .max(128, "Password must be at most 128 characters.")
  .regex(/[a-z]/, "Include a lowercase letter.")
  .regex(/[A-Z]/, "Include an uppercase letter.")
  .regex(/[0-9]/, "Include a number.");
export const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(255),
  password: z.string().min(1, "Enter your password.").max(128),
});
export const registrationSchema = loginSchema
  .extend({
    name: z.string().trim().min(2, "Enter your full name.").max(100),
    password: passwordSchema,
    confirmPassword: z.string(),
    role: z.enum(["customer", "merchant"]),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: "Passwords must match.",
    path: ["confirmPassword"],
  });
export const safeDestination = (path?: string) =>
  path?.startsWith("/") &&
  !path.startsWith("//") &&
  !path.includes("\\") &&
  // eslint-disable-next-line no-control-regex
  !/[\x00-\x1f]/.test(path)
    ? path
    : undefined;
