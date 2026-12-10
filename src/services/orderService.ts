import type { CustomerInfo } from "@/types/order";
import type { CartItem, Product } from "@/types/product";

export const FREE_SHIPPING_THRESHOLD = 5000;
export const SHIPPING_FEE = 250;

export function shippingFor(subtotal: number): number {
  if (subtotal <= 0) return 0;
  return subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : SHIPPING_FEE;
}

export type CustomerErrors = Partial<Record<keyof CustomerInfo, string>>;

export function validateCustomer(c: CustomerInfo): CustomerErrors {
  const e: CustomerErrors = {};
  if (c.name.trim().length < 2) e.name = "Please enter your full name.";
  if (!/^\S+@\S+\.\S+$/.test(c.email.trim())) e.email = "Enter a valid email address.";
  if (!/^\+?[0-9\s-]{9,15}$/.test(c.phone.trim())) e.phone = "Enter a valid phone number.";
  if (c.address.trim().length < 5) e.address = "Enter your delivery address.";
  if (c.city.trim().length < 2) e.city = "Enter your city.";
  return e;
}

/** Returns a list of problems that would make the cart unpurchasable. */
export function validateCart(items: CartItem[], products: Product[]): string[] {
  const problems: string[] = [];
  if (items.length === 0) problems.push("Your cart is empty.");
  for (const it of items) {
    const p = products.find((x) => x.id === it.productId);
    if (!p || p.status !== "active" || (p.approvalStatus ?? "approved") !== "approved")
      problems.push("An item in your cart is no longer available.");
    else if (!Number.isInteger(it.quantity) || it.quantity < 1)
      problems.push(`Invalid quantity for ${p.name}.`);
    else if (it.quantity > p.stock) problems.push(`Only ${p.stock} of ${p.name} left in stock.`);
    else if (!(p.price > 0)) problems.push(`${p.name} has an invalid price.`);
  }
  return problems;
}
