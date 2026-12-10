import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Minus, Plus, ShoppingCart, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useCart } from "@/context/CartContext";
import { useStore } from "@/context/StoreContext";
import { validateCart, FREE_SHIPPING_THRESHOLD } from "@/services/orderService";
import { ProductImage } from "@/components/products/ProductImage";
import { EmptyState } from "@/components/common/EmptyState";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { formatPrice } from "@/utils/format";
import { useI18n } from "@/i18n/I18nProvider";

export const Route = createFileRoute("/_authenticated/cart")({
  head: () => ({
    meta: [
      { title: "Your cart — Yosti Store" },
      { name: "description", content: "Review the items in your Yosti Store shopping cart." },
      { property: "og:title", content: "Your cart — Yosti Store" },
      { property: "og:description", content: "Review the items in your shopping cart." },
    ],
  }),
  component: CartPage,
});

export function OrderSummary({
  subtotal,
  shipping,
  total,
  count,
}: {
  subtotal: number;
  shipping: number;
  total: number;
  count: number;
}) {
  const { t } = useI18n();
  return (
    <dl className="space-y-3 text-sm">
      <div className="flex justify-between">
        <dt className="text-muted-foreground">{t("shop.itemsCount", { count })}</dt>
        <dd>{formatPrice(subtotal)}</dd>
      </div>
      <div className="flex justify-between">
        <dt className="text-muted-foreground">{t("shop.shipping")}</dt>
        <dd>{shipping === 0 ? t("shop.free") : formatPrice(shipping)}</dd>
      </div>
      <div className="flex justify-between border-t pt-3 text-base font-bold">
        <dt>{t("shop.total")}</dt>
        <dd className="text-primary">{formatPrice(total)}</dd>
      </div>
    </dl>
  );
}

function CartPage() {
  const cart = useCart();
  const { products } = useStore();
  const navigate = useNavigate();
  const { t, tx } = useI18n();

  if (cart.lines.length === 0)
    return (
      <div className="container-page py-16">
        <EmptyState
          icon={ShoppingCart}
          title={t("shop.cartEmptyTitle")}
          text={t("shop.cartEmptyText")}
          action={
            <Button asChild>
              <Link to="/shop">{t("shop.startShopping")}</Link>
            </Button>
          }
        />
      </div>
    );

  const checkout = () => {
    const problems = validateCart(cart.items, products);
    if (problems.length) return problems.forEach((p) => toast.error(tx(p)));
    navigate({ to: "/checkout" });
  };

  const change = (id: string, q: number) => {
    const r = cart.setQuantity(id, q);
    if (!r.ok) toast.error(tx(r.error));
  };

  return (
    <div className="container-page py-8">
      <h1 className="mb-6 text-3xl font-bold">{t("shop.shoppingCart")}</h1>
      <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
        <div className="divide-y rounded-2xl border bg-card">
          {cart.lines.map(({ product, quantity, lineTotal }) => (
            <div key={product.id} className="flex gap-4 p-4">
              <Link to="/product/$id" params={{ id: product.id }}>
                <ProductImage
                  src={product.image}
                  alt={product.name}
                  className="h-24 w-24 rounded-xl"
                />
              </Link>
              <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <Link
                    to="/product/$id"
                    params={{ id: product.id }}
                    className="font-semibold hover:text-primary"
                  >
                    {product.name}
                  </Link>
                  <p className="text-sm text-muted-foreground">
                    {formatPrice(product.price)} ·{" "}
                    {t("shop.inStockShort", { count: product.stock })}
                  </p>
                </div>
                <div className="flex items-center gap-4">
                  <div className="flex items-center rounded-full border">
                    <button
                      className="p-2 disabled:opacity-40"
                      aria-label={t("shop.decrease")}
                      disabled={quantity <= 1}
                      onClick={() => change(product.id, quantity - 1)}
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-8 text-center text-sm font-semibold">{quantity}</span>
                    <button
                      className="p-2 disabled:opacity-40"
                      aria-label={t("shop.increase")}
                      disabled={quantity >= product.stock}
                      onClick={() => change(product.id, quantity + 1)}
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="w-24 text-right font-semibold sm:w-28">{formatPrice(lineTotal)}</p>
                  <button
                    aria-label={t("shop.removeNamed", { name: product.name })}
                    className="text-muted-foreground hover:text-destructive"
                    onClick={() => {
                      cart.remove(product.id);
                      toast.success(t("shop.itemRemoved"));
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
          <div className="flex flex-wrap justify-between gap-2 p-4">
            <Button variant="ghost" asChild>
              <Link to="/shop">← {t("shop.continueShopping")}</Link>
            </Button>
            <ConfirmDialog
              trigger={<Button variant="outline">{t("shop.clearCart")}</Button>}
              title={t("shop.clearCartTitle")}
              description={t("shop.clearCartText")}
              confirmLabel={t("shop.clearCart")}
              onConfirm={() => {
                cart.clear();
                toast.success(t("shop.cartCleared"));
              }}
            />
          </div>
        </div>
        <aside className="h-fit rounded-2xl border bg-card p-6 shadow-card">
          <h2 className="mb-4 text-lg font-semibold">{t("shop.orderSummary")}</h2>
          <OrderSummary
            subtotal={cart.subtotal}
            shipping={cart.shipping}
            total={cart.total}
            count={cart.totalQuantity}
          />
          {cart.shipping > 0 && (
            <p className="mt-3 text-xs text-muted-foreground">
              {t("shop.freeDeliveryMore", {
                amount: formatPrice(FREE_SHIPPING_THRESHOLD - cart.subtotal),
              })}
            </p>
          )}
          <Button size="lg" className="mt-6 w-full" onClick={checkout}>
            {t("shop.proceedCheckout")}
          </Button>
        </aside>
      </div>
    </div>
  );
}
