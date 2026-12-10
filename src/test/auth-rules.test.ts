import { describe, it, expect } from "vitest";
import { passwordSchema, registrationSchema, safeDestination } from "@/services/authRules";

describe("Individual account rules", () => {
  const data = {
    name: "Chala Ashenafi",
    email: "example@gmail.com",
    password: "Strong123",
    confirmPassword: "Strong123",
    role: "customer",
  };
  it("requires at least eight password characters", () => {
    expect(passwordSchema.safeParse("Abcd123").success).toBe(false);
    expect(passwordSchema.safeParse("Abcd1234").success).toBe(true);
  });
  it("requires upper and lowercase letters and numbers", () => {
    for (const p of ["password1", "PASSWORD1", "Password"])
      expect(passwordSchema.safeParse(p).success).toBe(false);
  });
  it("requires matching confirmation", () => {
    expect(registrationSchema.safeParse({ ...data, confirmPassword: "Different123" }).success).toBe(
      false,
    );
    expect(registrationSchema.safeParse(data).success).toBe(true);
  });
  it("rejects invalid email addresses", () => {
    expect(registrationSchema.safeParse({ ...data, email: "bad-email" }).success).toBe(false);
  });
  it("allows customer or merchant but never public administrator signup", () => {
    expect(registrationSchema.safeParse({ ...data, role: "admin" }).success).toBe(false);
    expect(registrationSchema.safeParse({ ...data, role: "merchant" }).success).toBe(true);
  });
  it("rejects external redirect destinations", () => {
    expect(safeDestination("//evil.example")).toBeUndefined();
    expect(safeDestination("/\\evil.example")).toBeUndefined();
    expect(safeDestination("/shop")).toBe("/shop");
  });
});
