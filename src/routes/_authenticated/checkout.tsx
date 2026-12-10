import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Lock, ShoppingCart } from "lucide-react";
import { toast } from "sonner";
import { useCart } from "@/context/CartContext";
import { useStore } from "@/context/StoreContext";
import { useAuth } from "@/context/AuthContext";
import { validateCustomer, type CustomerErrors } from "@/services/orderService";
import type { CustomerInfo } from "@/types/order";
import { EmptyState } from "@/components/common/EmptyState";
import { ProductImage } from "@/components/products/ProductImage";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { formatPrice } from "@/utils/format";
import { OrderSummary } from "./cart";
import { useI18n } from "@/i18n/I18nProvider";
import type { TKey } from "@/i18n/types";

export const Route = createFileRoute("/_authenticated/checkout")({
  head: () => ({
    meta: [
      { title: "Checkout — Yosti Store" },
      { name: "description", content: "Enter delivery details and place your Yosti Store order." },
      { property: "og:title", content: "Checkout — Yosti Store" },
      { property: "og:description", content: "Enter delivery details and place your order." },
    ],
  }),
  component: Checkout,
});

const fields: { k: keyof CustomerInfo; label: TKey; type?: string; full?: boolean }[] = [
  { k: "name", label: "shop.fullName" },
  { k: "email", label: "shop.emailLabel", type: "email" },
  { k: "phone", label: "shop.phoneNumber", type: "tel" },
  { k: "city", label: "shop.city" },
  { k: "address", label: "shop.deliveryAddress", full: true },
];

function Checkout() {
  const cart = useCart();
  const { placeOrder } = useStore();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { t, tx } = useI18n();
  const [c, setC] = useState<CustomerInfo>({
    name: "",
    email: "",
    phone: "",
    address: "",
    city: "",
    notes: "",
  });
  const [errors, setErrors] = useState<CustomerErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  useEffect(() => {
    if (user) setC((p) => ({ ...p, name: p.name || user.name, email: p.email || user.email }));
  }, [user]);

  useEffect(() => {
    setIdempotencyKey(crypto.randomUUID());
  }, [cart.items.length, cart.subtotal]);

  if (cart.lines.length === 0)
    return (
      <div className="container-page py-16">
        <EmptyState
          icon={ShoppingCart}
          title={t("shop.nothingToCheckout")}
          text={t("shop.cartIsEmpty")}
          action={
            <Button asChild>
              <Link to="/shop">{t("shop.goShopping")}</Link>
            </Button>
          }
        />
      </div>
    );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const errs = validateCustomer(c);
    setErrors(errs);
    if (Object.keys(errs).length) return toast.error(t("shop.fixFields"));
    setSubmitting(true);
    const r = await placeOrder(cart.items, c, idempotencyKey);
    setSubmitting(false);
    if (!r.ok) return toast.error(tx(r.error));
    cart.clear();
    toast.success(t("shop.orderPlaced"));
    navigate({ to: "/orders/$id", params: { id: r.orderId } });
  };

  return (
    <div className="container-page py-8">
      <h1 className="mb-6 text-3xl font-bold">{t("shop.checkout")}</h1>
      <form onSubmit={submit} noValidate className="grid gap-8 lg:grid-cols-[1fr_380px]">
        <div className="rounded-2xl border bg-card p-6 shadow-card">
          <h2 className="mb-4 text-lg font-semibold">{t("shop.deliveryDetails")}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {fields.map((f) => (
              <div key={f.k} className={`space-y-1.5 ${f.full ? "sm:col-span-2" : ""}`}>
                <Label htmlFor={f.k}>{t(f.label)} *</Label>
                <Input
                  id={f.k}
                  type={f.type ?? "text"}
                  value={c[f.k] ?? ""}
                  onChange={(e) => setC({ ...c, [f.k]: e.target.value })}
                  aria-invalid={!!errors[f.k]}
                  aria-describedby={errors[f.k] ? `${f.k}-err` : undefined}
                />
                {errors[f.k] && (
                  <p id={`${f.k}-err`} className="text-xs text-destructive">
                    {tx(errors[f.k])}
                  </p>
                )}
              </div>
            ))}
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="notes">{t("shop.deliveryNotes")}</Label>
              <Textarea
                id="notes"
                value={c.notes}
                onChange={(e) => setC({ ...c, notes: e.target.value })}
              />
            </div>
          </div>
          <p className="mt-6 flex items-center gap-2 rounded-lg bg-accent p-3 text-sm text-accent-foreground">
            <Lock className="h-4 w-4 shrink-0" /> {t("shop.payOnDelivery")}
          </p>
        </div>
        <aside className="h-fit rounded-2xl border bg-card p-6 shadow-card">
          <h2 className="mb-4 text-lg font-semibold">{t("shop.yourOrder")}</h2>
          <ul className="mb-4 space-y-3">
            {cart.lines.map((l) => (
              <li key={l.product.id} className="flex items-center gap-3 text-sm">
                <ProductImage src={l.product.image} alt="" className="h-12 w-12 rounded-lg" />
                <span className="flex-1">
                  {l.product.name} <span className="text-muted-foreground">× {l.quantity}</span>
                </span>
                <span className="font-medium">{formatPrice(l.lineTotal)}</span>
              </li>
            ))}
          </ul>
          <OrderSummary
            subtotal={cart.subtotal}
            shipping={cart.shipping}
            total={cart.total}
            count={cart.totalQuantity}
          />
          <Button type="submit" size="lg" className="mt-6 w-full" disabled={submitting}>
            {submitting ? t("shop.placingOrder") : t("shop.placeOrder")}
          </Button>
        </aside>
      </form>
    </div>
  );
}
