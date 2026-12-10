import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type ProductMutationOutcome = { ok: true; id?: string } | { ok: false; error: string };

const productInputSchema = z.object({
  isNew: z.boolean(),
  product: z.object({
    id: z.string().max(120).optional(),
    name: z.string().trim().min(3, "Name must be at least 3 characters.").max(200),
    description: z.string().trim().min(10, "Description must be at least 10 characters.").max(4000),
    price: z.number().finite().positive("Enter a price greater than 0."),
    originalPrice: z.number().finite().positive().nullable().optional(),
    category: z
      .string()
      .trim()
      .min(2, "Choose a valid category.")
      .max(40, "Choose a valid category.")
      .regex(/^[a-z0-9-]+$/i, "Choose a valid category."),
    image: z
      .string()
      .trim()
      .min(1, "Add a product image (upload or URL).")
      .refine(
        (v) => !/^(javascript|vbscript|data:text\/html):/i.test(v),
        "Add a valid product image.",
      ),
    images: z.array(z.string().trim().min(1)).max(12).optional(),
    stock: z.number().int().min(0, "Stock must be a whole number >= 0."),
    sku: z
      .string()
      .trim()
      .regex(/^[A-Z0-9-]{4,20}$/i, "SKU: 4-20 letters, numbers or dashes.")
      .transform((s) => s.toUpperCase()),
    merchantId: z.string().trim().max(120).optional(),
    featured: z.boolean(),
    tags: z.array(z.string().trim().max(40)).max(20),
    status: z.enum(["active", "draft"]),
  }),
});

const friendlyProductError = (message: string | undefined, fallback: string) => {
  if (!message) return fallback;
  if (/row-level security|permission denied|violates row-level/i.test(message))
    return "You don't have permission to do that.";
  if (/products_sku_key/.test(message)) return "This SKU is already used by another product.";
  if (/foreign key/i.test(message))
    return "This product is in customers' wishlists or orders. Set it to Draft instead.";
  return message;
};

/**
 * Server-authenticated product create/update.
 * Never trusts a client-supplied merchantId for non-admin merchants: derives ownership
 * strictly from the verified authenticated user's approved & active merchant record.
 */
export const saveProductFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => productInputSchema.parse(input))
  .handler(async ({ data, context }): Promise<ProductMutationOutcome> => {
    const { isNew, product } = data;
    if (
      product.originalPrice != null &&
      (!Number.isFinite(product.originalPrice) || product.originalPrice <= product.price)
    ) {
      return { ok: false, error: "Original price must be higher than the price." };
    }

    const { data: roles } = await context.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    const isAdmin = Boolean(roles?.some((r) => r.role === "admin"));

    let resolvedMerchantId = "";
    if (!isAdmin) {
      const { data: merchant } = await context.supabase
        .from("merchants")
        .select("id, approved, status, categories")
        .eq("owner_user_id", context.userId)
        .maybeSingle();

      if (!merchant || !merchant.approved || merchant.status !== "active") {
        return {
          ok: false,
          error: "Only approved, active merchants can manage products.",
        };
      }
      if (product.merchantId && product.merchantId !== merchant.id) {
        return {
          ok: false,
          error: "You don't have permission to manage another merchant's products.",
        };
      }
      if (
        Array.isArray(merchant.categories) &&
        merchant.categories.length > 0 &&
        !merchant.categories.includes(product.category)
      ) {
        return { ok: false, error: "Your store is not allowed to sell in this category." };
      }
      resolvedMerchantId = merchant.id;
    } else {
      resolvedMerchantId = product.merchantId?.trim() ?? "";
      if (isNew) {
        if (!resolvedMerchantId) {
          return { ok: false, error: "Choose a store first." };
        }
        const { data: targetMerchant } = await context.supabase
          .from("merchants")
          .select("id")
          .eq("id", resolvedMerchantId)
          .maybeSingle();
        if (!targetMerchant) {
          return { ok: false, error: "Selected store does not exist." };
        }
      }
    }

    const images = product.images?.length ? product.images : [product.image];
    const row: Record<string, unknown> = {
      name: product.name,
      description: product.description,
      price: product.price,
      original_price: product.originalPrice ?? null,
      category: product.category,
      image: product.image,
      images,
      stock: product.stock,
      sku: product.sku,
      featured: product.featured,
      tags: product.tags,
      status: product.status,
    };

    if (isNew) {
      const { data: created, error } = await context.supabase
        .from("products")
        .insert({
          ...(row as Record<string, never>),
          merchant_id: resolvedMerchantId,
          source: "merchant",
          rating: 0,
          review_count: 0,
          approval_status: isAdmin ? "approved" : "pending",
        })
        .select("id")
        .single();
      if (error) {
        return {
          ok: false,
          error: friendlyProductError(error.message, "Could not create product."),
        };
      }
      return { ok: true, id: created.id };
    }

    if (!product.id) {
      return { ok: false, error: "Product ID is required." };
    }
    const { data: updated, error } = await context.supabase
      .from("products")
      .update(row as Record<string, never>)
      .eq("id", product.id)
      .select("id");
    if (error) {
      return { ok: false, error: friendlyProductError(error.message, "Could not save product.") };
    }
    if (!updated?.length) {
      return { ok: false, error: "You don't have permission to edit this product." };
    }
    return { ok: true, id: product.id };
  });

/**
 * Server-authenticated product deletion. Enforces admin OR active approved merchant ownership.
 */
export const deleteProductFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ id: z.string().trim().min(1).max(120) }).parse(input))
  .handler(async ({ data, context }): Promise<ProductMutationOutcome> => {
    const { data: roles } = await context.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    const isAdmin = Boolean(roles?.some((r) => r.role === "admin"));

    if (!isAdmin) {
      const { data: merchant } = await context.supabase
        .from("merchants")
        .select("id, approved, status")
        .eq("owner_user_id", context.userId)
        .maybeSingle();
      if (!merchant || !merchant.approved || merchant.status !== "active") {
        return {
          ok: false,
          error: "Only approved, active merchants can delete products.",
        };
      }
    }

    const { data: deleted, error } = await context.supabase
      .from("products")
      .delete()
      .eq("id", data.id)
      .select("id");
    if (error) {
      return { ok: false, error: friendlyProductError(error.message, "Could not delete product.") };
    }
    if (!deleted?.length) {
      return { ok: false, error: "You don't have permission to delete this product." };
    }
    return { ok: true };
  });
