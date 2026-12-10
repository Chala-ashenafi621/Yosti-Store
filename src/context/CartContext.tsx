import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { CartItem, Product } from "@/types/product";
import { storage, isArray } from "@/services/storage";
import { shippingFor } from "@/services/orderService";
import { useStore } from "./StoreContext";
import { useAuth } from "@/context/AuthContext";

interface Line {
  product: Product;
  quantity: number;
  lineTotal: number;
}
type Result = { ok: true } | { ok: false; error: string };

interface CartState {
  items: CartItem[];
  lines: Line[];
  totalQuantity: number;
  subtotal: number;
  shipping: number;
  total: number;
  add: (productId: string, qty?: number) => Result;
  setQuantity: (productId: string, qty: number) => Result;
  remove: (productId: string) => void;
  clear: () => void;
}

const Ctx = createContext<CartState | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const { products, ready } = useStore();
  const { user } = useAuth();
  // Keep cart in browser storage for guests and per-account once signed in.
  const GUEST_KEY = "cart:v2:guest";
  const KEY = user ? `cart:v2:${user.id}` : GUEST_KEY;
  const [items, setItems] = useState<CartItem[]>([]);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);

  useEffect(() => {
    const readValid = (k: string) =>
      storage
        .get<CartItem[]>(k, [], isArray as (v: unknown) => v is CartItem[])
        .filter(
          (i) => typeof i.productId === "string" && Number.isInteger(i.quantity) && i.quantity > 0,
        );

    const base = readValid(KEY);
    if (user) {
      const guestItems = readValid(GUEST_KEY);
      if (guestItems.length > 0) {
        const merged = [...base];
        for (const gi of guestItems) {
          const existing = merged.find((x) => x.productId === gi.productId);
          if (existing) existing.quantity += gi.quantity;
          else merged.push({ ...gi });
        }
        storage.set(GUEST_KEY, []);
        setItems(merged);
        setLoadedKey(KEY);
        return;
      }
    }
    setItems(base);
    setLoadedKey(KEY);
  }, [KEY, user]);
  useEffect(() => {
    if (loadedKey === KEY) storage.set(KEY, items);
  }, [items, KEY, loadedKey]);

  const lines = useMemo(
    () =>
      items.flatMap((i) => {
        const product = products.find((p) => p.id === i.productId);
        return product
          ? [{ product, quantity: i.quantity, lineTotal: product.price * i.quantity }]
          : [];
      }),
    [items, products],
  );

  const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0);
  const shipping = shippingFor(subtotal);

  const value: CartState = {
    items: ready ? items : [],
    lines,
    totalQuantity: lines.reduce((s, l) => s + l.quantity, 0),
    subtotal,
    shipping,
    total: subtotal + shipping,
    add: (productId, qty = 1) => {
      const p = products.find((x) => x.id === productId);
      if (!p) return { ok: false, error: "Product not available." };
      const current = items.find((i) => i.productId === productId)?.quantity ?? 0;
      if (p.stock <= 0) return { ok: false, error: `${p.name} is out of stock.` };
      if (current + qty > p.stock)
        return {
          ok: false,
          error: `Only ${p.stock} available — you already have ${current} in your cart.`,
        };
      setItems((prev) =>
        prev.some((i) => i.productId === productId)
          ? prev.map((i) => (i.productId === productId ? { ...i, quantity: i.quantity + qty } : i))
          : [...prev, { productId, quantity: qty }],
      );
      return { ok: true };
    },
    setQuantity: (productId, qty) => {
      const p = products.find((x) => x.id === productId);
      if (!p) return { ok: false, error: "Product not available." };
      if (qty < 1) return { ok: false, error: "Quantity must be at least 1." };
      if (qty > p.stock) return { ok: false, error: `Only ${p.stock} in stock.` };
      setItems((prev) =>
        prev.map((i) => (i.productId === productId ? { ...i, quantity: qty } : i)),
      );
      return { ok: true };
    },
    remove: (productId) => setItems((prev) => prev.filter((i) => i.productId !== productId)),
    clear: () => setItems([]),
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useCart must be used inside CartProvider");
  return v;
}
