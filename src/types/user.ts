import type { Language } from "@/i18n/languages";

export type UserRole = "customer" | "merchant" | "admin";
export type UserAccountStatus = "active" | "suspended" | "banned";

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  merchantId?: string;
  createdAt: string;
}

export type SessionUser = User & {
  approved?: boolean;
  merchantStatus?: "active" | "suspended";
  reviewStatus?: "pending" | "approved" | "rejected";
  accountStatus?: UserAccountStatus;
  suspendedUntil?: string | null;
  banReason?: string | null;
  chatRestricted?: boolean;
  preferredLanguage?: Language | null;
  hasPassword?: boolean;
  googleLinked?: boolean;
};
