import { useMemo } from "react";
import { useAuth } from "@/context/AuthContext";
import { useStore } from "@/context/StoreContext";

/** Products, orders and store that belong to the logged-in merchant. */
export function useMerchantData() {
  const { user } = useAuth();
  const { allProducts, orders, stores, merchants } = useStore();
  const merchantId = user?.merchantId ?? "";
  return useMemo(() => {
    const products = allProducts.filter((p) => p.merchantId === merchantId);
    const myOrders = orders
      .filter((o) => o.items.some((i) => i.merchantId === merchantId))
      .map((o) => {
        const items = o.items.filter((i) => i.merchantId === merchantId);
        return {
          ...o,
          items,
          merchantTotal: items
            .filter((i) => i.status !== "rejected" && i.status !== "cancelled")
            .reduce((s, i) => s + i.price * i.quantity, 0),
        };
      });
    const sales = myOrders
      .filter((o) => o.status !== "cancelled")
      .reduce((s, o) => s + o.merchantTotal, 0);
    return {
      merchantId,
      store: stores.find((s) => s.merchantId === merchantId),
      merchant: merchants.find((m) => m.id === merchantId),
      products,
      orders: myOrders,
      sales,
      lowStock: products.filter((p) => p.stock <= 5),
    };
  }, [allProducts, orders, stores, merchants, merchantId]);
}
