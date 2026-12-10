import { useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { PackageSearch, SlidersHorizontal, X } from "lucide-react";
import { z } from "zod";
import { useStore } from "@/context/StoreContext";
import { ProductGrid } from "@/components/products/ProductCard";
import { EmptyState } from "@/components/common/EmptyState";
import { MainStoreBanner } from "@/components/store/MainStoreBanner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { filterProducts, type SortKey } from "@/utils/filterProducts";
import { useI18n } from "@/i18n/I18nProvider";
import { categoryName } from "@/i18n/helpers";

const searchSchema = z.object({
  q: z.string().optional(),
  category: z.string().optional(),
  merchant: z.string().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  rating: z.number().optional(),
  inStock: z.boolean().optional(),
  sort: z.enum(["relevance", "price-asc", "price-desc", "rating", "newest"]).optional(),
});

export const Route = createFileRoute("/_authenticated/shop")({
  validateSearch: (s) => searchSchema.parse(s),
  head: () => ({
    meta: [
      { title: "Shop all products — Yosti Store" },
      {
        name: "description",
        content: "Browse and filter products by category, price, merchant and rating.",
      },
      { property: "og:title", content: "Shop all products — Yosti Store" },
      {
        property: "og:description",
        content: "Browse and filter products by category, price, merchant and rating.",
      },
    ],
  }),
  component: Shop,
});

const PAGE = 12;

function Shop() {
  const s = Route.useSearch();
  const navigate = useNavigate({ from: "/shop" });
  const { products, categories, stores, merchants } = useStore();
  const activeStores = useMemo(() => {
    const okMerchants = new Set(
      merchants.filter((m) => m.approved && m.status === "active").map((m) => m.id),
    );
    return stores.filter((st) => st.status === "active" && okMerchants.has(st.merchantId));
  }, [stores, merchants]);
  const { t } = useI18n();
  const [shown, setShown] = useState(PAGE);
  const [mobileFilters, setMobileFilters] = useState(false);

  const update = (patch: Partial<z.infer<typeof searchSchema>>) => {
    setShown(PAGE);
    navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true });
  };

  const results = useMemo(() => filterProducts(products, s), [products, s]);
  const selectedCategory = categories.find((c) => c.id === s.category);
  const title = s.category
    ? categoryName(t, s.category, selectedCategory?.name)
    : t("common.allProducts");

  const filters = (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <Label htmlFor="f-q">{t("shop.search")}</Label>
        <Input
          id="f-q"
          value={s.q ?? ""}
          onChange={(e) => update({ q: e.target.value || undefined })}
          placeholder={t("shop.productNamePlaceholder")}
        />
      </div>
      <div>
        <p className="mb-2 text-sm font-semibold">{t("shop.category")}</p>
        <div className="space-y-1">
          <button
            className={`block w-full rounded-md px-2 py-1 text-left text-sm ${!s.category ? "bg-primary-soft font-semibold text-primary" : "hover:bg-muted"}`}
            onClick={() => update({ category: undefined })}
          >
            {t("shop.allCategories")}
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              className={`block w-full rounded-md px-2 py-1 text-left text-sm ${s.category === c.id ? "bg-primary-soft font-semibold text-primary" : "hover:bg-muted"}`}
              onClick={() => update({ category: c.id })}
            >
              {categoryName(t, c.id, c.name)}
            </button>
          ))}
        </div>
      </div>
      <div>
        <p className="mb-2 text-sm font-semibold">{t("shop.priceEtb")}</p>
        <div className="flex gap-2">
          <Input
            aria-label={t("shop.minPrice")}
            type="number"
            min={0}
            placeholder={t("shop.min")}
            value={s.min ?? ""}
            onChange={(e) => update({ min: e.target.value ? Number(e.target.value) : undefined })}
          />
          <Input
            aria-label={t("shop.maxPrice")}
            type="number"
            min={0}
            placeholder={t("shop.max")}
            value={s.max ?? ""}
            onChange={(e) => update({ max: e.target.value ? Number(e.target.value) : undefined })}
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="f-merchant">{t("shop.seller")}</Label>
        <select
          id="f-merchant"
          value={s.merchant ?? ""}
          onChange={(e) => update({ merchant: e.target.value || undefined })}
          className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">{t("shop.allSellers")}</option>
          {activeStores.map((m) => (
            <option key={m.merchantId} value={m.merchantId}>
              {m.name}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="f-rating">{t("shop.minRating")}</Label>
        <select
          id="f-rating"
          value={s.rating ?? ""}
          onChange={(e) => update({ rating: e.target.value ? Number(e.target.value) : undefined })}
          className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">{t("shop.anyRating")}</option>
          {[4.5, 4, 3.5].map((r) => (
            <option key={r} value={r}>
              {t("shop.ratingUp", { value: r })}
            </option>
          ))}
        </select>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox
          checked={!!s.inStock}
          onCheckedChange={(v) => update({ inStock: v === true ? true : undefined })}
        />{" "}
        {t("shop.inStockOnly")}
      </label>
      <Button
        variant="outline"
        className="w-full"
        onClick={() => {
          setShown(PAGE);
          navigate({ search: {}, replace: true });
        }}
      >
        {t("shop.clearFilters")}
      </Button>
    </div>
  );

  return (
    <div className="container-page py-8">
      <div className="mb-6">
        <MainStoreBanner compact />
      </div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">{title}</h1>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {t("shop.productsFound", { count: results.length })}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            className="lg:hidden"
            onClick={() => setMobileFilters((o) => !o)}
          >
            {mobileFilters ? (
              <X className="mr-1 h-4 w-4" />
            ) : (
              <SlidersHorizontal className="mr-1 h-4 w-4" />
            )}{" "}
            {t("shop.filters")}
          </Button>
          <label className="sr-only" htmlFor="sort">
            {t("shop.sortBy")}
          </label>
          <select
            id="sort"
            value={s.sort ?? "relevance"}
            onChange={(e) => update({ sort: e.target.value as SortKey })}
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="relevance">{t("shop.sortFeatured")}</option>
            <option value="price-asc">{t("shop.sortPriceAsc")}</option>
            <option value="price-desc">{t("shop.sortPriceDesc")}</option>
            <option value="rating">{t("shop.sortRating")}</option>
            <option value="newest">{t("shop.sortNewest")}</option>
          </select>
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-[240px_1fr]">
        <aside
          className={`${mobileFilters ? "block" : "hidden"} rounded-2xl border bg-card p-5 lg:block lg:self-start`}
        >
          {filters}
        </aside>
        <div>
          {results.length === 0 ? (
            <EmptyState
              icon={PackageSearch}
              title={t("shop.noMatchTitle")}
              text={t("shop.noMatchText")}
              action={
                <Button onClick={() => navigate({ search: {} })}>{t("shop.clearFilters")}</Button>
              }
            />
          ) : (
            <>
              <ProductGrid products={results.slice(0, shown)} />
              {shown < results.length && (
                <div className="mt-8 text-center">
                  <Button variant="outline" size="lg" onClick={() => setShown((n) => n + PAGE)}>
                    {t("shop.loadMore", { count: results.length - shown })}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
