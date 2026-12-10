import { categoryById } from "@/data/categories";
import type { TKey } from "./types";

type T = (key: TKey) => string;
/** Category names come from the translation files; unknown ids fall back to the DB or stored name. */
export function categoryName(t: T, id: string, fallbackName?: string) {
  const key = `categories.${id}` as TKey;
  const v = t(key);
  return v === key ? fallbackName || categoryById(id)?.name || id : v;
}
export function categoryDescription(t: T, id: string, fallbackDescription?: string) {
  const key = `categories.${id}_desc` as TKey;
  const v = t(key);
  return v === key ? fallbackDescription || categoryById(id)?.description || "" : v;
}
/** Order, product, merchant and store statuses. */
export function statusLabel(t: T, status: string) {
  const key = `common.status_${status}` as TKey;
  const v = t(key);
  return v === key ? status : v;
}
export function roleLabel(t: T, role: string) {
  const key = `common.role_${role}` as TKey;
  const v = t(key);
  return v === key ? role : v;
}
/** Customer-facing order status names (e.g. "Pending approval"). */
export function orderStatusLabel(t: T, status: string) {
  const key = `shop.orderStatus_${status}` as TKey;
  const v = t(key);
  return v === key ? status : v;
}
