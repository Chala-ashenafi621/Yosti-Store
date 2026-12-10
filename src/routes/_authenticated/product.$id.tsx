import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  Eye,
  EyeOff,
  Heart,
  MessageSquare,
  Minus,
  PackageX,
  Plus,
  ShoppingCart,
  Star,
  Store,
  Trash2,
  Truck,
} from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/context/StoreContext";
import { useAuth } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import { useWishlist } from "@/context/WishlistContext";
import {
  fetchProductReviews,
  moderateReviewRpc,
  submitProductReviewRpc,
  type ProductReview,
} from "@/services/dataService";
import { openConversation } from "@/services/messagingService";
import { ProductImage } from "@/components/products/ProductImage";
import { ProductGrid } from "@/components/products/ProductCard";
import { Rating } from "@/components/common/Rating";
import { EmptyState } from "@/components/common/EmptyState";
import { StatusPill } from "@/components/dashboard/DashboardShell";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { discountPct, formatDate, formatPrice } from "@/utils/format";
import { cn } from "@/lib/utils";
import { useI18n } from "@/i18n/I18nProvider";
import { categoryName } from "@/i18n/helpers";

export const Route = createFileRoute("/_authenticated/product/$id")({
  head: () => ({
    meta: [
      { title: "Product details — Yosti Store" },
      {
        name: "description",
        content: "Product details, price, stock and merchant information on Yosti Store.",
      },
      { property: "og:title", content: "Product details — Yosti Store" },
      {
        property: "og:description",
        content: "Product details, price, stock and merchant information.",
      },
    ],
  }),
  component: ProductPage,
});

function ProductPage() {
  const { id } = Route.useParams();
  const { products, allProducts, orders, ready, getStore, reload } = useStore();
  const { user } = useAuth();
  const cart = useCart();
  const wish = useWishlist();
  const navigate = useNavigate();
  const { t, tx } = useI18n();

  const publicProduct = products.find((p) => p.id === id);
  const rawProduct = allProducts.find((p) => p.id === id);
  const canPreviewUnapproved =
    !!rawProduct &&
    (user?.role === "admin" ||
      (user?.role === "merchant" && user.merchantId === rawProduct.merchantId));
  const product = publicProduct ?? (canPreviewUnapproved ? rawProduct : undefined);

  const [active, setActive] = useState(0);
  const [qty, setQty] = useState(1);

  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [selectedOrderItemId, setSelectedOrderItemId] = useState("");
  const [reviewBusy, setReviewBusy] = useState(false);
  const [modBusyId, setModBusyId] = useState<string | null>(null);
  const [chatBusy, setChatBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void fetchProductReviews(id).then((list) => {
      if (alive) setReviews(list);
    });
    return () => {
      alive = false;
    };
  }, [id]);

  const deliveredOrderItems = useMemo(() => {
    if (!user) return [];
    const matches: Array<{ orderItemId: string; orderId: string; createdAt: string }> = [];
    for (const o of orders) {
      if (o.userId !== user.id) continue;
      for (const oi of o.items) {
        if (
          oi.productId === id &&
          (oi.status === "delivered" ||
            (o.status === "delivered" && oi.status !== "rejected" && oi.status !== "cancelled"))
        ) {
          matches.push({ orderItemId: oi.id, orderId: o.id, createdAt: o.createdAt });
        }
      }
    }
    return matches;
  }, [orders, user, id]);

  useEffect(() => {
    if (deliveredOrderItems.length > 0 && !selectedOrderItemId) {
      setSelectedOrderItemId(deliveredOrderItems[0]!.orderItemId);
    }
  }, [deliveredOrderItems, selectedOrderItemId]);

  const existingUserReview = useMemo(() => {
    if (!user) return undefined;
    return reviews.find(
      (r) =>
        r.userId === user.id &&
        (!selectedOrderItemId || !r.orderItemId || r.orderItemId === selectedOrderItemId),
    );
  }, [reviews, user, selectedOrderItemId]);

  useEffect(() => {
    if (existingUserReview) {
      setReviewRating(existingUserReview.rating);
      setReviewComment(existingUserReview.comment);
    }
  }, [existingUserReview]);

  if (!product) {
    if (!ready)
      return (
        <div className="container-page py-20 text-center text-muted-foreground">
          {t("common.loading")}
        </div>
      );
    return (
      <div className="container-page py-16">
        <EmptyState
          icon={PackageX}
          title={t("shop.productNotFound")}
          text={t("shop.productNotFoundText")}
          action={
            <Button asChild>
              <Link to="/shop">{t("shop.browseProducts")}</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const store = getStore(product.merchantId);
  const images = product.images.length ? product.images : [product.image];
  const related = products
    .filter((p) => p.category === product.category && p.id !== product.id)
    .slice(0, 4);
  const off = discountPct(product.price, product.originalPrice);
  const liked = wish.has(product.id);
  const isOwnerMerchant = user?.role === "merchant" && user.merchantId === product.merchantId;
  const isPubliclyApproved =
    (product.approvalStatus ?? "approved") === "approved" && product.status === "active";

  const addToCart = () => {
    const r = cart.add(product.id, qty);
    if (r.ok) toast.success(t("shop.addedQtyToCart", { qty, name: product.name }));
    else toast.error(tx(r.error));
  };

  const handleMessageMerchant = async () => {
    if (!user) {
      await navigate({ to: "/auth" });
      return;
    }
    setChatBusy(true);
    const res = await openConversation({
      type: "product_inquiry",
      productId: product.id,
    });
    setChatBusy(false);
    if (!res.ok) {
      toast.error(tx(res.error));
      return;
    }
    await navigate({ to: "/messages", search: { conversation: res.data.id } as never });
  };

  const submitReview = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (reviewRating < 1 || reviewRating > 5) {
      toast.error(t("shop.ratingRequired"));
      return;
    }
    setReviewBusy(true);
    const res = await submitProductReviewRpc(
      product.id,
      reviewRating,
      reviewComment.trim(),
      selectedOrderItemId || undefined,
    );
    setReviewBusy(false);
    if (!res.ok) {
      toast.error(tx(res.error));
      return;
    }
    toast.success(t("shop.reviewSubmitted"));
    const [updatedList] = await Promise.all([fetchProductReviews(product.id), reload()]);
    setReviews(updatedList);
  };

  const handleModerateReview = async (reviewId: string, action: "hide" | "unhide" | "delete") => {
    setModBusyId(reviewId);
    const res = await moderateReviewRpc(reviewId, action);
    setModBusyId(null);
    if (!res.ok) {
      toast.error(tx(res.error));
      return;
    }
    toast.success(t("shop.reviewModerated"));
    const [updatedList] = await Promise.all([fetchProductReviews(product.id), reload()]);
    setReviews(updatedList);
  };

  return (
    <div className="container-page py-8">
      <nav
        aria-label={t("shop.breadcrumb")}
        className="mb-6 flex flex-wrap gap-2 text-sm text-muted-foreground"
      >
        <Link to="/" className="hover:text-foreground">
          {t("shop.home")}
        </Link>
        <span>/</span>
        <Link to="/shop" className="hover:text-foreground">
          {t("common.shop")}
        </Link>
        <span>/</span>
        <Link to="/shop" search={{ category: product.category }} className="hover:text-foreground">
          {categoryName(t, product.category)}
        </Link>
        <span>/</span>
        <span className="text-foreground">{product.name}</span>
      </nav>

      {!isPubliclyApproved && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
          <div>
            <p className="font-semibold text-foreground">{t("dashboard.notPublicNotice")}</p>
            {product.approvalNote && (
              <p className="text-xs text-muted-foreground">
                {t("dashboard.adminNoteLabel")}: {product.approvalNote}
              </p>
            )}
          </div>
          <StatusPill status={product.approvalStatus ?? "approved"} />
        </div>
      )}

      <div className="grid gap-10 lg:grid-cols-2">
        <div>
          <ProductImage
            key={images[active]}
            src={images[active] ?? product.image}
            alt={product.name}
            eager
            className="aspect-square w-full rounded-3xl border"
          />
          {images.length > 1 && (
            <div className="mt-4 flex gap-3">
              {images.map((img, i) => (
                <button
                  key={img}
                  onClick={() => setActive(i)}
                  aria-label={t("shop.showImage", { n: i + 1 })}
                  className={cn(
                    "overflow-hidden rounded-xl border-2",
                    i === active ? "border-primary" : "border-transparent",
                  )}
                >
                  <ProductImage src={img} alt="" className="h-20 w-20" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-primary">
            {categoryName(t, product.category)}
          </p>
          <h1 className="mt-2 text-3xl font-bold sm:text-4xl">{product.name}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-4">
            {product.reviewCount > 0 ? (
              <Rating value={product.rating} count={product.reviewCount} />
            ) : (
              <span className="text-xs text-muted-foreground">{t("shop.noReviewsYet")}</span>
            )}
            <span className="tabular-nums text-xs font-medium text-muted-foreground">
              {t("shop.soldDeliveredLine", {
                sold: product.unitsSold ?? 0,
                delivered: product.unitsDelivered ?? 0,
              })}
            </span>
          </div>
          <div className="mt-6 flex items-end gap-3">
            <p className="tabular-nums font-display text-3xl font-bold text-primary">
              {formatPrice(product.price)}
            </p>
            {product.originalPrice && (
              <p className="tabular-nums pb-1 text-muted-foreground line-through">
                {formatPrice(product.originalPrice)}
              </p>
            )}
            {off > 0 && (
              <span className="mb-1 rounded-full bg-highlight px-2 py-0.5 text-xs font-bold text-highlight-foreground">
                {t("shop.saveOff", { off })}
              </span>
            )}
          </div>
          <p className="mt-6 leading-relaxed text-muted-foreground">{product.description}</p>

          <p
            className={cn(
              "mt-6 text-sm font-semibold",
              product.stock === 0
                ? "text-destructive"
                : product.stock <= 5
                  ? "text-warning"
                  : "text-success",
            )}
          >
            {product.stock === 0
              ? t("shop.outOfStock")
              : product.stock <= 5
                ? t("shop.onlyLeft", { count: product.stock })
                : t("shop.inStockCount", { count: product.stock })}
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <div className="flex items-center rounded-full border">
              <button
                className="p-3 disabled:opacity-40"
                aria-label={t("shop.decreaseQty")}
                disabled={qty <= 1 || !isPubliclyApproved}
                onClick={() => setQty((q) => q - 1)}
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="tabular-nums w-10 text-center font-semibold" aria-live="polite">
                {qty}
              </span>
              <button
                className="p-3 disabled:opacity-40"
                aria-label={t("shop.increaseQty")}
                disabled={qty >= product.stock || !isPubliclyApproved}
                onClick={() => setQty((q) => q + 1)}
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
            <Button
              size="lg"
              className="flex-1 rounded-full"
              disabled={product.stock === 0 || !isPubliclyApproved}
              onClick={addToCart}
            >
              <ShoppingCart className="mr-2 h-4 w-4" /> {t("shop.addToCart")}
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="rounded-full"
              aria-label={liked ? t("shop.removeFromWishlist") : t("shop.addToWishlist")}
              onClick={() =>
                toast.success(
                  wish.toggle(product.id)
                    ? t("shop.addedToWishlist")
                    : t("shop.removedFromWishlist"),
                )
              }
            >
              <Heart className={cn("h-4 w-4", liked && "fill-destructive text-destructive")} />
            </Button>
          </div>

          <div className="mt-8 flex flex-col gap-3">
            <div className="flex flex-col gap-3 rounded-2xl border bg-card/50 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <div className="flex min-w-0 flex-1 items-center gap-3.5">
                {store ? (
                  <ProductImage
                    src={store.logo}
                    alt={store.name}
                    className="h-11 w-11 shrink-0 rounded-full border border-border/60"
                  />
                ) : (
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-secondary text-primary">
                    <Store className="h-5 w-5" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-muted-foreground">{t("shop.soldBy")}</p>
                  <Link
                    to="/shop"
                    search={{ merchant: product.merchantId }}
                    title={store?.name || product.merchantName}
                    className="block truncate font-semibold text-foreground hover:text-primary"
                  >
                    {store?.name || product.merchantName}
                  </Link>
                  {store?.city && (
                    <p className="truncate text-xs text-muted-foreground">{store.city}</p>
                  )}
                </div>
              </div>
              {!isOwnerMerchant && (
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full shrink-0 justify-center whitespace-nowrap rounded-full sm:w-auto"
                  disabled={chatBusy}
                  onClick={() => void handleMessageMerchant()}
                >
                  <MessageSquare className="mr-1.5 h-3.5 w-3.5" />
                  {t("messaging.messageMerchant")}
                </Button>
              )}
            </div>
            <div className="flex items-center gap-3.5 rounded-2xl border bg-card/50 p-4">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Truck className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-foreground">{t("shop.deliveryDays")}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {t("shop.sku", { sku: product.sku })}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Customer Reviews Section (Delivery-gated, PostgreSQL-backed) */}
      <section className="mt-14 rounded-3xl border bg-card p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
          <div>
            <h2 className="text-2xl font-bold">{t("shop.customerReviews")}</h2>
            <p className="text-sm text-muted-foreground">
              {product.reviewCount > 0
                ? t("shop.reviewsSummary", {
                    rating: product.rating.toFixed(1),
                    count: product.reviewCount,
                  })
                : t("shop.noReviewsYet")}
            </p>
          </div>
        </div>

        <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_360px]">
          <div className="space-y-4">
            {reviews.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("shop.beFirstToReview")}</p>
            ) : (
              reviews.map((rev) => (
                <div
                  key={rev.id}
                  className={cn(
                    "rounded-2xl border bg-background p-4",
                    rev.isHidden && "opacity-60 border-dashed",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold">{rev.authorName}</p>
                      {rev.isHidden && (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">
                          {t("shop.hiddenReviewBadge")}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">
                        {formatDate(rev.createdAt)}
                      </span>
                      {user?.role === "admin" && (
                        <div className="flex items-center gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            disabled={modBusyId === rev.id}
                            aria-label={
                              rev.isHidden ? t("shop.unhideReview") : t("shop.hideReview")
                            }
                            onClick={() =>
                              void handleModerateReview(rev.id, rev.isHidden ? "unhide" : "hide")
                            }
                          >
                            {rev.isHidden ? (
                              <Eye className="h-3.5 w-3.5" />
                            ) : (
                              <EyeOff className="h-3.5 w-3.5" />
                            )}
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-destructive"
                            disabled={modBusyId === rev.id}
                            aria-label={t("shop.deleteReview")}
                            onClick={() => void handleModerateReview(rev.id, "delete")}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="mt-1 flex gap-0.5 text-primary">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star
                        key={i}
                        className={cn(
                          "h-3.5 w-3.5",
                          i < rev.rating ? "fill-primary" : "text-muted-foreground/30",
                        )}
                      />
                    ))}
                  </div>
                  {rev.comment && (
                    <p className="mt-2 text-sm text-muted-foreground">{rev.comment}</p>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="h-fit space-y-4 rounded-2xl border bg-background p-5">
            <h3 className="font-semibold">
              {existingUserReview ? t("shop.updateYourReview") : t("shop.writeReview")}
            </h3>
            {!user ? (
              <div className="space-y-3">
                <p className="text-xs text-muted-foreground">{t("shop.reviewRequiresDelivery")}</p>
                <Button asChild variant="outline" className="w-full rounded-full">
                  <Link to="/auth">{t("shop.signInToReview")}</Link>
                </Button>
              </div>
            ) : isOwnerMerchant ? (
              <p className="text-xs text-muted-foreground">{t("shop.merchantCannotReviewOwn")}</p>
            ) : deliveredOrderItems.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t("shop.reviewRequiresDelivery")}</p>
            ) : (
              <form onSubmit={submitReview} className="space-y-4">
                {deliveredOrderItems.length > 1 && (
                  <div className="space-y-1">
                    <label
                      htmlFor="review-order-item"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      {t("shop.selectDeliveredOrder")}
                    </label>
                    <select
                      id="review-order-item"
                      value={selectedOrderItemId}
                      onChange={(e) => setSelectedOrderItemId(e.target.value)}
                      className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs"
                    >
                      {deliveredOrderItems.map((m) => (
                        <option key={m.orderItemId} value={m.orderItemId}>
                          {m.orderId} · {formatDate(m.createdAt)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-label={`${n} stars`}
                      onClick={() => setReviewRating(n)}
                      className="rounded p-1 hover:bg-muted"
                    >
                      <Star
                        className={cn(
                          "h-5 w-5",
                          n <= reviewRating
                            ? "fill-primary text-primary"
                            : "text-muted-foreground/40",
                        )}
                      />
                    </button>
                  ))}
                </div>
                <Textarea
                  rows={3}
                  maxLength={1500}
                  placeholder={t("shop.reviewOptionalPlaceholder")}
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                />
                <Button type="submit" className="w-full rounded-full" disabled={reviewBusy}>
                  {existingUserReview ? t("shop.updateYourReview") : t("shop.submitReview")}
                </Button>
              </form>
            )}
          </div>
        </div>
      </section>

      {related.length > 0 && (
        <section className="mt-16">
          <h2 className="mb-6 text-2xl font-bold">{t("shop.youMayLike")}</h2>
          <ProductGrid products={related} />
        </section>
      )}
    </div>
  );
}
