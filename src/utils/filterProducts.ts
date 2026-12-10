import type { Product } from "@/types/product";

export type SortKey = "relevance" | "price-asc" | "price-desc" | "rating" | "newest";

export interface ProductFilters {
  q?: string;
  category?: string;
  merchant?: string;
  min?: number;
  max?: number;
  rating?: number;
  inStock?: boolean;
  sort?: SortKey;
}

/** Pure filtering + sorting so it can be unit-tested and reused. */
export function filterProducts(products: Product[], f: ProductFilters): Product[] {
  const q = f.q?.trim().toLowerCase();
  const list = products.filter(
    (p) =>
      (!q ||
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q))) &&
      (!f.category || p.category === f.category) &&
      (!f.merchant || p.merchantId === f.merchant) &&
      (f.min === undefined || p.price >= f.min) &&
      (f.max === undefined || p.price <= f.max) &&
      (f.rating === undefined || p.rating >= f.rating) &&
      (!f.inStock || p.stock > 0),
  );
  switch (f.sort) {
    case "price-asc":
      return list.sort((a, b) => a.price - b.price);
    case "price-desc":
      return list.sort((a, b) => b.price - a.price);
    case "rating":
      return list.sort((a, b) => b.rating - a.rating);
    case "newest":
      return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    default:
      return list.sort((a, b) => Number(b.featured) - Number(a.featured));
  }
}
