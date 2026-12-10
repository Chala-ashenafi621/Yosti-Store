import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { categories as defaultCategories } from "@/data/categories";
import type { CartItem, Product } from "@/types/product";
import type { Order, OrderItemStatus, OrderStatus, CustomerInfo } from "@/types/order";
import type { Merchant, Store, AccountStatus } from "@/types/store";
import { useAuth } from "@/context/AuthContext";
import * as db from "@/services/dataService";
import type { CategoryRecord, Result } from "@/services/dataService";
import {
  reviewMerchant as reviewMerchantFn,
  type ReviewOutcome,
} from "@/lib/merchantReview.functions";

interface StoreState {
  ready: boolean;
  loadError: boolean;
  /** All products this account may see (shoppers: active; merchants also their drafts; admin: all). */
  allProducts: Product[];
  /** Only products visible to shoppers (active, store and merchant active). */
  products: Product[];
  /** Active categories for catalog browsing; Admin sees all including inactive in adminCategories. */
  categories: CategoryRecord[];
  allCategories: CategoryRecord[];
  orders: Order[];
  merchants: Merchant[];
  stores: Store[];
  getProduct: (id: string) => Product | undefined;
  getStore: (merchantId: string) => Store | undefined;
  reload: () => Promise<void>;
  upsertProduct: (p: Product, isNew?: boolean) => Promise<Result>;
  deleteProduct: (id: string) => Promise<Result>;
  placeOrder: (
    items: CartItem[],
    customer: CustomerInfo,
    idempotencyKey?: string,
  ) => Promise<{ ok: true; orderId: string } | { ok: false; error: string }>;
  setItemStatus: (itemId: string, status: OrderItemStatus) => Promise<Result>;
  setOrderStatus: (orderId: string, status: OrderStatus) => Promise<Result>;
  updateStore: (s: Store) => Promise<Result>;
  /** The marketplace's main store (Yosti Store). */
  mainStore: Store | undefined;
  reviewMerchant: (id: string, decision: "approved" | "rejected") => Promise<ReviewOutcome>;
  setMerchantActive: (id: string, active: boolean) => Promise<Result>;
  setStoreStatus: (id: string, status: AccountStatus) => Promise<Result>;
  upsertCategory: (input: {
    id: string;
    name: string;
    description: string;
    image: string;
    sortOrder: number;
    active: boolean;
  }) => Promise<Result>;
  deleteCategory: (id: string) => Promise<Result>;
}

const Ctx = createContext<StoreState | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const { user, ready: authReady } = useAuth();
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [allProducts, setAll] = useState<Product[]>([]);
  const [allCategories, setAllCategories] = useState<CategoryRecord[]>(
    defaultCategories.map((c, idx) => ({ ...c, sortOrder: idx, active: true })),
  );
  const [orders, setOrders] = useState<Order[]>([]);
  const [merchants, setMerchants] = useState<Merchant[]>([]);
  const [stores, setStores] = useState<Store[]>([]);

  const reload = useCallback(async () => {
    setLoadError(false);
    try {
      const [m, o] = await Promise.all([
        db.fetchMarketplace(user?.role === "admin"),
        user ? db.fetchOrders() : Promise.resolve([] as Order[]),
      ]);
      setAll(m.products);
      setMerchants(m.merchants);
      setStores(m.stores);
      setAllCategories(m.categories);
      setOrders(o);
    } catch (e) {
      console.error(e);
      setLoadError(true);
    } finally {
      setReady(true);
    }
  }, [user]);

  useEffect(() => {
    if (!authReady) return;
    setReady(false);
    void reload();
  }, [authReady, user?.id, user?.role, reload]);

  const products = useMemo(() => {
    const live = new Set(stores.filter((s) => s.status === "active").map((s) => s.merchantId));
    const okMerchants = new Set(
      merchants.filter((m) => m.approved && m.status === "active").map((m) => m.id),
    );
    return allProducts.filter(
      (p) =>
        p.status === "active" &&
        (p.approvalStatus ?? "approved") === "approved" &&
        live.has(p.merchantId) &&
        okMerchants.has(p.merchantId),
    );
  }, [allProducts, stores, merchants]);

  const categories = useMemo(() => allCategories.filter((c) => c.active), [allCategories]);

  const after = async <T extends { ok: boolean }>(r: T) => {
    if (r.ok) await reload();
    return r;
  };

  const value: StoreState = {
    ready,
    loadError,
    allProducts,
    products,
    categories,
    allCategories,
    orders,
    merchants,
    stores,
    getProduct: (id) => allProducts.find((p) => p.id === id),
    getStore: (id) => stores.find((s) => s.merchantId === id),
    reload,
    upsertProduct: async (p, isNew) =>
      after(await db.saveProduct(p, isNew ?? !allProducts.some((x) => x.id === p.id))),
    deleteProduct: async (id) => after(await db.removeProduct(id)),
    placeOrder: async (items, customer, idempotencyKey) =>
      after(await db.placeOrderRpc(items, customer, idempotencyKey)),
    setItemStatus: async (itemId, status) => after(await db.setOrderItemStatus(itemId, status)),
    setOrderStatus: async (orderId, status) => after(await db.adminSetOrderStatus(orderId, status)),
    updateStore: async (s) => after(await db.saveStore(s)),
    mainStore: stores.find((s) => s.isMain),
    reviewMerchant: async (id, decision) => {
      try {
        return await after(await reviewMerchantFn({ data: { merchantId: id, decision } }));
      } catch {
        return { ok: false, error: "Could not reach the server. Please try again." };
      }
    },
    setMerchantActive: async (id, active) => after(await db.setMerchantActive(id, active)),
    setStoreStatus: async (id, status) => after(await db.setStoreStatus(id, status)),
    upsertCategory: async (input) => after(await db.upsertCategoryRpc(input)),
    deleteCategory: async (id) => after(await db.deleteCategoryRpc(id)),
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useStore must be used inside StoreProvider");
  return v;
}
