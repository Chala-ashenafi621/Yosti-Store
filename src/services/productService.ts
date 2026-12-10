import type { Product, ProductFormData } from "@/types/product";
import { isValidCategory } from "@/data/categories";

/** Product form helpers. Products themselves are stored in the database (see dataService). */
export type FormErrors = Partial<Record<keyof ProductFormData, string>>;

export function validateProductForm(
  f: ProductFormData,
  existing: Product[],
  editingId?: string,
  validCategoryIds?: string[],
): FormErrors {
  const e: FormErrors = {};
  if (f.name.trim().length < 3) e.name = "Name must be at least 3 characters.";
  if (f.description.trim().length < 10)
    e.description = "Description must be at least 10 characters.";
  const price = Number(f.price);
  if (!f.price || !Number.isFinite(price) || price <= 0) e.price = "Enter a price greater than 0.";
  if (f.originalPrice) {
    const op = Number(f.originalPrice);
    if (!Number.isFinite(op) || op <= price)
      e.originalPrice = "Original price must be higher than the price.";
  }
  const catOk = validCategoryIds
    ? validCategoryIds.includes(f.category)
    : isValidCategory(f.category);
  if (!f.category || !catOk) e.category = "Choose a valid category.";
  const stock = Number(f.stock);
  if (f.stock === "" || !Number.isInteger(stock) || stock < 0)
    e.stock = "Stock must be a whole number ≥ 0.";
  const sku = f.sku.trim();
  if (!/^[A-Z0-9-]{4,20}$/i.test(sku)) e.sku = "SKU: 4–20 letters, numbers or dashes.";
  else if (existing.some((p) => p.sku.toLowerCase() === sku.toLowerCase() && p.id !== editingId))
    e.sku = "This SKU is already used.";
  if (!f.image) e.image = "Add a product image (upload or URL).";
  return e;
}

export function formFromProduct(p?: Product): ProductFormData {
  return {
    name: p?.name ?? "",
    description: p?.description ?? "",
    price: p ? String(p.price) : "",
    originalPrice: p?.originalPrice ? String(p.originalPrice) : "",
    category: p?.category ?? "",
    stock: p ? String(p.stock) : "",
    sku: p?.sku ?? "",
    tags: p?.tags.join(", ") ?? "",
    featured: p?.featured ?? false,
    status: p?.status ?? "active",
    image: p?.image ?? "",
  };
}

export function productFromForm(
  f: ProductFormData,
  base: { merchantId: string; merchantName: string },
  existing?: Product,
): Product {
  const image = f.image.trim();
  return {
    id: existing?.id ?? `pm-${Date.now().toString(36)}`,
    name: f.name.trim(),
    description: f.description.trim(),
    price: Number(f.price),
    originalPrice: f.originalPrice ? Number(f.originalPrice) : undefined,
    category: f.category as Product["category"],
    image,
    images: existing && existing.image === image ? existing.images : [image],
    rating: existing?.rating ?? 0,
    reviewCount: existing?.reviewCount ?? 0,
    stock: Number(f.stock),
    sku: f.sku.trim().toUpperCase(),
    merchantId: base.merchantId,
    merchantName: base.merchantName,
    featured: f.featured,
    tags: f.tags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean),
    createdAt: existing?.createdAt ?? new Date().toISOString(),
    status: f.status,
    approvalStatus: existing?.approvalStatus ?? "pending",
    source: existing?.source ?? "merchant",
  };
}
