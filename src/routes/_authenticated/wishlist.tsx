import { useI18n } from "@/i18n/I18nProvider";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Heart, ShoppingCart, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useWishlist } from "@/context/WishlistContext";
import { useCart } from "@/context/CartContext";
import { useStore } from "@/context/StoreContext";
import { EmptyState } from "@/components/common/EmptyState";
import { ProductImage } from "@/components/products/ProductImage";
import { Button } from "@/components/ui/button";
import { formatPrice } from "@/utils/format";

export const Route = createFileRoute("/_authenticated/wishlist")({
  head: () => ({
    meta: [
      { title: "Wishlist — Yosti Store" },
      { name: "description", content: "Products you saved for later on Yosti Store." },
      { property: "og:title", content: "Wishlist — Yosti Store" },
      { property: "og:description", content: "Products you saved for later." },
    ],
  }),
  component: Wishlist,
});

function Wishlist() {
  const wish = useWishlist();
  const cart = useCart();
  const { products } = useStore();
  const { t, tx } = useI18n();
  const items = wish.items.flatMap((w) => {
    const p = products.find((x) => x.id === w.productId);
    return p ? [p] : [];
  });

  if (items.length === 0)
    return (
      <div className="container-page py-16">
        <EmptyState
          icon={Heart}
          title={t("shop.wishlistEmptyTitle")}
          text={t("shop.wishlistEmptyText")}
          action={
            <Button asChild>
              <Link to="/shop">{t("shop.discoverProducts")}</Link>
            </Button>
          }
        />
      </div>
    );

  return (
    <div className="container-page py-8">
      <h1 className="mb-6 text-3xl font-bold">
        {t("shop.wishlistTitle", { count: items.length })}
      </h1>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((p) => (
          <div key={p.id} className="flex gap-4 rounded-2xl border bg-card p-4">
            <Link to="/product/$id" params={{ id: p.id }}>
              <ProductImage src={p.image} alt={p.name} className="h-24 w-24 rounded-xl" />
            </Link>
            <div className="flex flex-1 flex-col">
              <Link
                to="/product/$id"
                params={{ id: p.id }}
                className="font-semibold hover:text-primary"
              >
                {p.name}
              </Link>
              <p className="font-bold text-primary">{formatPrice(p.price)}</p>
              <div className="mt-auto flex gap-2 pt-2">
                <Button
                  size="sm"
                  disabled={p.stock === 0}
                  onClick={() => {
                    const r = cart.add(p.id);
                    if (!r.ok) return toast.error(tx(r.error));
                    wish.remove(p.id);
                    toast.success(t("shop.movedToCart"));
                  }}
                >
                  <ShoppingCart className="mr-1 h-3.5 w-3.5" />
                  {t("shop.moveToCart")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t("shop.remove")}
                  onClick={() => {
                    wish.remove(p.id);
                    toast.success(t("shop.removed"));
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
