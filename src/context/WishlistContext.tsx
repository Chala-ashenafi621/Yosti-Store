import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { WishlistItem } from "@/types/product";
import { useAuth } from "@/context/AuthContext";
import { addWishlist, fetchWishlist, removeWishlist } from "@/services/dataService";

interface WishlistState {
  items: WishlistItem[];
  has: (id: string) => boolean;
  /** Returns true if added, false if it was already there (no duplicates). */
  add: (id: string) => boolean;
  remove: (id: string) => void;
  toggle: (id: string) => boolean;
}

const Ctx = createContext<WishlistState | null>(null);

/** Wishlist saved to the signed-in account in the database. */
export function WishlistProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [items, setItems] = useState<WishlistItem[]>([]);

  useEffect(() => {
    if (!user) {
      setItems([]);
      return;
    }
    let alive = true;
    void fetchWishlist(user.id).then((w) => {
      if (alive) setItems(w);
    });
    return () => {
      alive = false;
    };
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const has = (id: string) => items.some((i) => i.productId === id);
  const add = (id: string) => {
    if (!user || has(id)) return false;
    setItems((prev) => [...prev, { productId: id, addedAt: new Date().toISOString() }]);
    void addWishlist(user.id, id).then((ok) => {
      if (!ok) setItems((prev) => prev.filter((i) => i.productId !== id));
    });
    return true;
  };
  const remove = (id: string) => {
    if (!user) return;
    setItems((prev) => prev.filter((i) => i.productId !== id));
    void removeWishlist(user.id, id);
  };

  const value: WishlistState = {
    items,
    has,
    add,
    remove,
    toggle: (id) => {
      if (has(id)) {
        remove(id);
        return false;
      }
      return add(id);
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWishlist() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWishlist must be used inside WishlistProvider");
  return v;
}
