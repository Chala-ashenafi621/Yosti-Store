import type { CategoryId } from "./product";

export type AccountStatus = "active" | "suspended";
export type ReviewStatus = "pending" | "approved" | "rejected";

export interface Merchant {
  id: string;
  ownerUserId: string | null;
  ownerName: string;
  email: string;
  categories: CategoryId[];
  status: AccountStatus;
  approved: boolean;
  reviewStatus: ReviewStatus;
  reviewedAt: string | null;
  joinedAt: string;
}

/** The public storefront belonging to a merchant. */
export interface Store {
  merchantId: string;
  name: string;
  description: string;
  logo: string;
  email: string;
  phone: string;
  city: string;
  status: AccountStatus;
  /** The marketplace's main store (Yosti Store). */
  isMain: boolean;
}
