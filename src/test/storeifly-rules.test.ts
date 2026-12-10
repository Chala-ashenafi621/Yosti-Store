import { describe, expect, it } from "vitest";
import { getInitialProducts } from "@/data/products";
import { categories } from "@/data/categories";
import { validateCart, shippingFor } from "@/services/orderService";
import { filterProducts } from "@/utils/filterProducts";

describe("Storeifly data rules", () => {
  const products = getInitialProducts();

  it("has exactly 100 initial products", () => {
    expect(products).toHaveLength(100);
  });

  it("has exactly 10 products in each of the 10 categories", () => {
    expect(categories).toHaveLength(10);
    for (const c of categories)
      expect(products.filter((p) => p.category === c.id)).toHaveLength(10);
  });

  it("has unique ids, names and SKUs", () => {
    expect(new Set(products.map((p) => p.id)).size).toBe(100);
    expect(new Set(products.map((p) => p.name)).size).toBe(100);
    expect(new Set(products.map((p) => p.sku)).size).toBe(100);
  });

  it("rejects cart quantities above stock", () => {
    const p = products[0]!;
    expect(validateCart([{ productId: p.id, quantity: p.stock + 1 }], products)).toHaveLength(1);
    expect(validateCart([{ productId: p.id, quantity: 1 }], products)).toHaveLength(0);
  });

  it("charges ETB 250 shipping under ETB 5000 and free above", () => {
    expect(shippingFor(4999)).toBe(250);
    expect(shippingFor(5000)).toBe(0);
  });

  it("sorts price low to high", () => {
    const r = filterProducts(products, { sort: "price-asc" });
    expect(r[0]!.price).toBeLessThanOrEqual(r[99]!.price);
  });
});
