import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { categories as defaultCategories, type CategoryInfo } from "@/data/categories";
import type { CartItem, CategoryId, Product } from "@/types/product";
import type { CustomerInfo, Order, OrderItemStatus, OrderStatus } from "@/types/order";
import type { AccountStatus, Merchant, ReviewStatus, Store } from "@/types/store";

/**
 * All marketplace data lives in PostgreSQL. Row-level security / server RBAC decides what each
 * signed-in person can read or change; these helpers translate rows <-> app types.
 */
type Tables = Database["public"]["Tables"];
type ProductRow = Tables["products"]["Row"];
export type Result = { ok: true } | { ok: false; error: string };

export interface ProductReview {
  id: string;
  productId: string;
  orderItemId?: string | null;
  userId: string;
  authorName: string;
  rating: number;
  comment: string;
  isHidden?: boolean;
  moderationReason?: string | null;
  createdAt: string;
}

export interface CategoryRecord extends CategoryInfo {
  sortOrder: number;
  active: boolean;
}

const friendly = (message: string | undefined, fallback: string) => {
  if (!message) return fallback;
  if (/row-level security|permission denied|violates row-level/i.test(message))
    return "You don't have permission to do that.";
  if (/products_sku_key/.test(message)) return "This SKU is already used by another product.";
  return message;
};

export function productFromRow(
  r: ProductRow & { units_sold?: number; units_delivered?: number },
  storeNames: Map<string, string>,
): Product {
  const approval = r.approval_status;
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    price: Number(r.price),
    originalPrice: r.original_price == null ? undefined : Number(r.original_price),
    category: r.category as CategoryId,
    image: r.image,
    images: r.images.length ? r.images : [r.image],
    rating: Number(r.rating),
    reviewCount: r.review_count,
    unitsSold: Number(r.units_sold ?? 0),
    unitsDelivered: Number(r.units_delivered ?? 0),
    stock: r.stock,
    sku: r.sku,
    merchantId: r.merchant_id,
    merchantName: storeNames.get(r.merchant_id) ?? "",
    featured: r.featured,
    tags: r.tags,
    createdAt: r.created_at,
    status: r.status,
    approvalStatus:
      approval === "pending" || approval === "rejected" || approval === "approved"
        ? approval
        : "approved",
    approvalNote: r.approval_note ?? null,
    submittedAt: r.submitted_at ?? null,
    reviewedAt: r.reviewed_at ?? null,
    reviewedBy: r.reviewed_by ?? null,
    source: r.source === "seed" ? "seed" : "merchant",
  };
}

const MERCHANT_COLUMNS =
  "id,owner_user_id,owner_name,categories,status,joined_at,approved,review_status,reviewed_at";

type LooseSupabase = {
  from: (table: string) => {
    select: (cols: string) => {
      eq: (
        col: string,
        val: unknown,
      ) => {
        order: (
          col: string,
          opts?: { ascending?: boolean },
        ) => Promise<{
          data: Record<string, unknown>[] | null;
          error: { message: string } | null;
        }>;
      };
      order: (
        col: string,
        opts?: { ascending?: boolean },
      ) => Promise<{
        data: Record<string, unknown>[] | null;
        error: { message: string } | null;
      }>;
    };
  };
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
};

const looseClient = () => supabase as unknown as LooseSupabase;

/** Merchant owner emails are private; only administrators receive them (via a checked database function). */
export async function fetchMarketplace(isAdmin = false) {
  const [products, merchants, stores, emails, categoriesRes] = await Promise.all([
    supabase.from("products").select("*").order("created_at", { ascending: false }),
    supabase.from("merchants").select(MERCHANT_COLUMNS).order("joined_at"),
    supabase.from("stores").select("*"),
    isAdmin
      ? supabase.rpc("admin_merchant_emails")
      : Promise.resolve({ data: [] as { merchant_id: string; email: string }[] }),
    Promise.resolve(
      looseClient().from("categories").select("*").order("sort_order", { ascending: true }),
    ).catch(() => ({ data: null, error: null })),
  ]);
  const emailById = new Map((emails.data ?? []).map((e) => [e.merchant_id, e.email]));
  if (products.error) throw new Error("Could not load products.");
  const storeList: Store[] = (stores.data ?? [])
    .map((s) => ({
      merchantId: s.merchant_id,
      name: s.name,
      description: s.description,
      logo: s.logo,
      email: s.email,
      phone: s.phone,
      city: s.city,
      status: s.status,
      isMain: s.is_main,
    }))
    .sort((a, b) => Number(b.isMain) - Number(a.isMain));
  const names = new Map(storeList.map((s) => [s.merchantId, s.name]));
  const merchantList: Merchant[] = (merchants.data ?? []).map((m) => ({
    id: m.id,
    ownerUserId: m.owner_user_id,
    ownerName: m.owner_name,
    email: emailById.get(m.id) ?? "",
    categories: m.categories as CategoryId[],
    status: m.status,
    approved: m.approved,
    reviewStatus: m.review_status as ReviewStatus,
    reviewedAt: m.reviewed_at,
    joinedAt: m.joined_at,
  }));

  const rawCats = Array.isArray(categoriesRes?.data) ? categoriesRes.data : [];
  const categoryList: CategoryRecord[] =
    rawCats.length > 0
      ? rawCats.map((c, idx) => ({
          id: String(c.id ?? "") as CategoryId,
          name: String(c.name ?? ""),
          description: String(c.description ?? ""),
          image: String(c.image ?? "/images/cat-electronics.jpg"),
          sortOrder: Number(c.sort_order ?? idx),
          active: c.active === undefined ? true : Boolean(c.active),
        }))
      : defaultCategories.map((c, idx) => ({ ...c, sortOrder: idx, active: true }));

  return {
    products: (products.data ?? []).map((r) => productFromRow(r, names)),
    merchants: merchantList,
    stores: storeList,
    categories: categoryList,
  };
}

export async function fetchOrders(): Promise<Order[]> {
  const { data, error } = await supabase
    .from("orders")
    .select("*, order_items(*)")
    .order("created_at", { ascending: false });
  if (error) throw new Error("Could not load orders.");
  return (data ?? []).map((o) => ({
    id: o.id,
    userId: o.user_id,
    customer: o.customer as unknown as CustomerInfo,
    subtotal: Number(o.subtotal),
    shipping: Number(o.shipping),
    total: Number(o.total),
    status: o.status,
    createdAt: o.created_at,
    updatedAt: o.updated_at,
    items: (o.order_items ?? []).map((i) => ({
      id: i.id,
      productId: i.product_id,
      name: i.name,
      image: i.image,
      price: Number(i.price),
      quantity: i.quantity,
      merchantId: i.merchant_id,
      merchantName: i.merchant_name,
      status: i.status,
    })),
  }));
}

export async function saveProduct(p: Product, isNew: boolean): Promise<Result & { id?: string }> {
  const { saveProductFn } = await import("@/lib/products.functions");
  try {
    return await saveProductFn({
      data: {
        isNew,
        product: {
          id: isNew ? undefined : p.id,
          name: p.name,
          description: p.description,
          price: p.price,
          originalPrice: p.originalPrice ?? null,
          category: p.category,
          image: p.image,
          images: p.images.length ? p.images : [p.image],
          stock: p.stock,
          sku: p.sku,
          merchantId: p.merchantId,
          featured: p.featured,
          tags: p.tags,
          status: p.status,
        },
      },
    });
  } catch (err) {
    return {
      ok: false,
      error: friendly(
        err instanceof Error ? err.message : undefined,
        "Could not save the product.",
      ),
    };
  }
}

export async function removeProduct(id: string): Promise<Result> {
  const { deleteProductFn } = await import("@/lib/products.functions");
  try {
    return await deleteProductFn({ data: { id } });
  } catch (err) {
    return {
      ok: false,
      error: friendly(
        err instanceof Error ? err.message : undefined,
        "Could not delete the product.",
      ),
    };
  }
}

export async function placeOrderRpc(
  items: CartItem[],
  customer: CustomerInfo,
  idempotencyKey?: string,
): Promise<{ ok: true; orderId: string } | { ok: false; error: string }> {
  const { data, error } = await looseClient().rpc("place_order", {
    _items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
    _customer: { ...customer, notes: customer.notes ?? "" },
    ...(idempotencyKey ? { _idempotency_key: idempotencyKey } : {}),
  });
  if (error || !data)
    return { ok: false, error: friendly(error?.message, "Could not place your order.") };
  return { ok: true, orderId: String(data) };
}

export async function setOrderItemStatus(itemId: string, status: OrderItemStatus): Promise<Result> {
  const { error } = await supabase.rpc("set_order_item_status", {
    _item_id: itemId,
    _status: status,
  });
  return error
    ? { ok: false, error: friendly(error.message, "Could not update the item.") }
    : { ok: true };
}

export async function adminSetOrderStatus(orderId: string, status: OrderStatus): Promise<Result> {
  const { error } = await supabase.rpc("admin_set_order_status", {
    _order_id: orderId,
    _status: status,
  });
  return error
    ? { ok: false, error: friendly(error.message, "Could not update the order.") }
    : { ok: true };
}

export async function saveStore(s: Store): Promise<Result> {
  const { data, error } = await supabase
    .from("stores")
    .update({
      name: s.name,
      description: s.description,
      logo: s.logo,
      email: s.email,
      phone: s.phone,
      city: s.city,
    })
    .eq("merchant_id", s.merchantId)
    .select("merchant_id");
  if (error) return { ok: false, error: friendly(error.message, "Could not save store settings.") };
  if (!data?.length) return { ok: false, error: "You don't have permission to edit this store." };
  return { ok: true };
}

/** Admin only: suspend or reactivate an already-approved merchant (logs notification + sends email). */
export async function setMerchantActive(merchantId: string, active: boolean): Promise<Result> {
  const rpcRes = await looseClient().rpc("admin_set_merchant_active", {
    _merchant_id: merchantId,
    _active: active,
  });
  if (!rpcRes.error) return { ok: true };
  if (!/unknown rpc|could not find the function/i.test(rpcRes.error.message)) {
    return {
      ok: false,
      error: friendly(rpcRes.error.message, "Could not update the merchant."),
    };
  }

  const m = await supabase
    .from("merchants")
    .update({ status: active ? "active" : "suspended" })
    .eq("id", merchantId)
    .eq("review_status", "approved")
    .select("id");
  if (m.error)
    return { ok: false, error: friendly(m.error.message, "Could not update the merchant.") };
  if (!m.data?.length) return { ok: false, error: "Administrator access required." };
  const s = await supabase
    .from("stores")
    .update({ status: active ? "active" : "suspended" })
    .eq("merchant_id", merchantId);
  if (s.error)
    return { ok: false, error: friendly(s.error.message, "Could not update the store.") };
  return { ok: true };
}

export async function setStoreStatus(merchantId: string, status: AccountStatus): Promise<Result> {
  const { data, error } = await supabase
    .from("stores")
    .update({ status })
    .eq("merchant_id", merchantId)
    .select("merchant_id");
  if (error) return { ok: false, error: friendly(error.message, "Could not update the store.") };
  if (!data?.length) return { ok: false, error: "Administrator access required." };
  return { ok: true };
}

export async function upsertCategoryRpc(input: {
  id: string;
  name: string;
  description: string;
  image: string;
  sortOrder: number;
  active: boolean;
}): Promise<Result> {
  const { error } = await looseClient().rpc("admin_upsert_category", {
    _id: input.id,
    _name: input.name,
    _description: input.description,
    _image: input.image,
    _sort_order: input.sortOrder,
    _active: input.active,
  });
  return error
    ? { ok: false, error: friendly(error.message, "Could not save category.") }
    : { ok: true };
}

export async function deleteCategoryRpc(id: string): Promise<Result> {
  const { error } = await looseClient().rpc("admin_delete_category", { _id: id });
  return error
    ? { ok: false, error: friendly(error.message, "Could not delete category.") }
    : { ok: true };
}

export async function reviewProductRpc(
  productId: string,
  decision: "approved" | "rejected",
  note?: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await looseClient().rpc("admin_review_product", {
    _product_id: productId,
    _decision: decision,
    _note: note ?? "",
  });
  return error
    ? { ok: false, error: friendly(error.message, "Could not review product.") }
    : { ok: true };
}

export async function moderateReviewRpc(
  reviewId: string,
  action: "hide" | "unhide" | "delete",
  reason?: string,
): Promise<{ ok: true; rating: number; reviewCount: number } | { ok: false; error: string }> {
  const { data, error } = await looseClient().rpc("admin_moderate_review", {
    _review_id: reviewId,
    _action: action,
    _reason: reason ?? "",
  });
  if (error) {
    return { ok: false, error: friendly(error.message, "Could not moderate review.") };
  }
  const res = (data ?? {}) as { rating?: number; reviewCount?: number };
  return {
    ok: true,
    rating: Number(res.rating ?? 0),
    reviewCount: Number(res.reviewCount ?? 0),
  };
}

export async function fetchProductReviews(productId: string): Promise<ProductReview[]> {
  const { data, error } = await looseClient()
    .from("product_reviews")
    .select("*")
    .eq("product_id", productId)
    .order("created_at", { ascending: false });
  if (error || !Array.isArray(data)) return [];
  return data.map((r) => ({
    id: String(r.id ?? ""),
    productId: String(r.product_id ?? ""),
    orderItemId: r.order_item_id ? String(r.order_item_id) : null,
    userId: String(r.user_id ?? ""),
    authorName: String(r.author_name ?? "Customer"),
    rating: Number(r.rating ?? 5),
    comment: String(r.comment ?? ""),
    isHidden: Boolean(r.is_hidden ?? false),
    moderationReason: r.moderation_reason ? String(r.moderation_reason) : null,
    createdAt: String(r.created_at ?? ""),
  }));
}

export async function submitProductReviewRpc(
  productId: string,
  rating: number,
  comment: string,
  orderItemId?: string,
): Promise<
  | { ok: true; rating: number; reviewCount: number; orderItemId?: string | null }
  | { ok: false; error: string }
> {
  const { data, error } = await looseClient().rpc("submit_product_review", {
    _product_id: productId,
    _rating: rating,
    _comment: comment,
    ...(orderItemId ? { _order_item_id: orderItemId } : {}),
  });
  if (error || !data) {
    return { ok: false, error: friendly(error?.message, "Could not submit your review.") };
  }
  const res = data as { rating?: number; reviewCount?: number; orderItemId?: string | null };
  return {
    ok: true,
    rating: Number(res.rating ?? rating),
    reviewCount: Number(res.reviewCount ?? 1),
    orderItemId: res.orderItemId ?? null,
  };
}

export async function fetchWishlist(userId: string) {
  const { data } = await supabase
    .from("wishlists")
    .select("product_id, added_at")
    .eq("user_id", userId);
  return (data ?? []).map((w) => ({ productId: w.product_id, addedAt: w.added_at }));
}
export async function addWishlist(userId: string, productId: string) {
  const { error } = await supabase
    .from("wishlists")
    .insert({ user_id: userId, product_id: productId });
  return !error;
}
export async function removeWishlist(userId: string, productId: string) {
  const { error } = await supabase
    .from("wishlists")
    .delete()
    .eq("user_id", userId)
    .eq("product_id", productId);
  return !error;
}
