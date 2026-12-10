import { Link } from "@tanstack/react-router";
import { ArrowRight, Heart, ShoppingCart } from "lucide-react";
import { toast } from "sonner";
import type { Product } from "@/types/product";
import { ProductImage } from "./ProductImage";
import { Rating } from "@/components/common/Rating";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import { useWishlist } from "@/context/WishlistContext";
import { formatPrice } from "@/utils/format";
import { cn } from "@/lib/utils";
import { useI18n } from "@/i18n/I18nProvider";
import { categoryName } from "@/i18n/helpers";

export function ProductCard({ product }: { product: Product }) {
  const { user } = useAuth();
  const cart = useCart();
  const wish = useWishlist();
  const { t, tx } = useI18n();
  const liked = wish.has(product.id);
  const hasRealRating = product.rating > 0 && product.reviewCount > 0;

  const stockLabel =
    product.stock === 0
      ? t("shop.outOfStock")
      : product.stock <= 5
        ? t("shop.lowStockLabel")
        : t("shop.inStockLabel");

  const stockTone =
    product.stock === 0 ? "text-destructive" : product.stock <= 5 ? "text-warning" : "text-primary";

  return (
    <article className="group relative flex flex-col overflow-hidden rounded-2xl border border-border/80 bg-card shadow-card transition duration-300 hover:-translate-y-1 hover:border-primary/40 hover:shadow-lift">
      <Link
        to="/product/$id"
        params={{ id: product.id }}
        className="relative block aspect-square overflow-hidden bg-secondary/40"
      >
        <ProductImage
          src={product.image}
          alt={product.name}
          className="h-full w-full transition duration-500 group-hover:scale-105"
        />
        {product.stock === 0 && (
          <span className="absolute inset-x-0 bottom-0 bg-background/90 py-1.5 text-center text-xs font-semibold text-foreground backdrop-blur-sm">
            {t("shop.outOfStock")}
          </span>
        )}
      </Link>

      <button
        type="button"
        aria-label={liked ? t("shop.removeFromWishlist") : t("shop.addToWishlist")}
        onClick={() => {
          if (!user) {
            toast.info(t("shop.signInForWishlist"));
            return;
          }
          const added = wish.toggle(product.id);
          toast.success(added ? t("shop.addedToWishlist") : t("shop.removedFromWishlist"));
        }}
        className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full border border-border/50 bg-background/85 shadow-card backdrop-blur-sm transition hover:scale-105"
      >
        <Heart
          className={cn("h-4 w-4", liked ? "fill-destructive text-destructive" : "text-foreground")}
        />
      </button>

      <div className="flex flex-1 flex-col gap-2 p-3.5 sm:p-4">
        <p className="truncate text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          {categoryName(t, product.category)} · {product.merchantName}
        </p>

        <Link
          to="/product/$id"
          params={{ id: product.id }}
          className="line-clamp-2 text-sm font-semibold leading-snug text-card-foreground transition-colors hover:text-primary sm:text-[15px]"
        >
          {product.name}
        </Link>

        {hasRealRating && <Rating value={product.rating} count={product.reviewCount} />}

        {((product.unitsSold ?? 0) > 0 || (product.unitsDelivered ?? 0) > 0) && (
          <p className="tabular-nums text-[11px] font-medium text-muted-foreground">
            {t("shop.soldDeliveredLine", {
              sold: product.unitsSold ?? 0,
              delivered: product.unitsDelivered ?? 0,
            })}
          </p>
        )}

        <div className="mt-auto flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 pt-2">
          <p className="tabular-nums text-base font-bold text-foreground sm:text-lg">
            {formatPrice(product.price)}
          </p>
          <span className={cn("text-xs font-medium", stockTone)}>{stockLabel}</span>
        </div>

        <div className="flex flex-col gap-2 pt-1.5 sm:flex-row sm:items-center">
          <Button
            size="sm"
            className="h-9 w-full flex-1 rounded-full text-xs font-semibold sm:text-sm"
            aria-label={t("shop.addNamedToCart", { name: product.name })}
            disabled={product.stock === 0}
            onClick={() => {
              const r = cart.add(product.id);
              if (r.ok) toast.success(t("shop.addedToCart"), { description: product.name });
              else toast.error(tx(r.error));
            }}
          >
            <ShoppingCart className="mr-1.5 h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{t("shop.addToCart")}</span>
          </Button>
          <Link
            to="/product/$id"
            params={{ id: product.id }}
            className="inline-flex h-8 shrink-0 items-center justify-center gap-1 whitespace-nowrap px-2 text-xs font-semibold text-muted-foreground transition-colors hover:text-primary"
          >
            {t("shop.viewDetails")}
            <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
      </div>
    </article>
  );
}

export function ProductGrid({ products }: { products: Product[] }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
      {products.map((p) => (
        <ProductCard key={p.id} product={p} />
      ))}
    </div>
  );
}
