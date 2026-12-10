export type CategoryId =
  | "electronics"
  | "fashion"
  | "shoes"
  | "watches"
  | "home"
  | "beauty"
  | "sports"
  | "gaming"
  | "books"
  | "bags";

export interface Category {
  id: CategoryId;
  name: string;
  description: string;
  image: string;
}

export type ProductStatus = "active" | "draft";
export type ProductApprovalStatus = "pending" | "approved" | "rejected";

export interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  originalPrice?: number;
  category: CategoryId;
  image: string;
  images: string[];
  rating: number;
  reviewCount: number;
  unitsSold?: number;
  unitsDelivered?: number;
  stock: number;
  sku: string;
  merchantId: string;
  merchantName: string;
  featured: boolean;
  tags: string[];
  createdAt: string;
  status: ProductStatus;
  approvalStatus: ProductApprovalStatus;
  approvalNote?: string | null;
  submittedAt?: string | null;
  reviewedAt?: string | null;
  reviewedBy?: string | null;
  /** "seed" = one of the 100 initial products, "merchant" = created in the dashboard */
  source: "seed" | "merchant";
}

export interface ProductFormData {
  name: string;
  description: string;
  price: string;
  originalPrice: string;
  category: CategoryId | "";
  stock: string;
  sku: string;
  tags: string;
  featured: boolean;
  status: ProductStatus;
  image: string;
}

export interface CartItem {
  productId: string;
  quantity: number;
}

export interface WishlistItem {
  productId: string;
  addedAt: string;
}
