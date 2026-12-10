import { Link } from "@tanstack/react-router";
import { ArrowRight, BadgeCheck, MapPin } from "lucide-react";
import { useStore } from "@/context/StoreContext";
import { ProductImage } from "@/components/products/ProductImage";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/I18nProvider";

/** Profile card for the marketplace's main store (Yosti Store). Every shopper-visible product is listed under it. */
export function MainStoreBanner({ compact = false }: { compact?: boolean }) {
  const { mainStore, products } = useStore();
  const { t } = useI18n();
  if (!mainStore) return null;
  const sellers = new Set(products.map((p) => p.merchantId)).size;
  return (
    <div
      className={`flex flex-wrap items-center gap-5 rounded-3xl border bg-card ${compact ? "p-4" : "p-6 sm:p-8"}`}
    >
      <ProductImage
        src={mainStore.logo}
        alt={t("shop.storeLogoAlt", { store: mainStore.name })}
        className={`${compact ? "h-14 w-14" : "h-20 w-20"} shrink-0 rounded-full`}
      />
      <div className="min-w-0 flex-1 basis-56">
        <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-widest text-primary">
          <BadgeCheck className="h-4 w-4" /> {t("shop.mainStore")}
        </p>
        <h2 className={`${compact ? "text-xl" : "text-2xl sm:text-3xl"} font-bold`}>
          {mainStore.name}
        </h2>
        {!compact && (
          <p className="mt-1 max-w-2xl text-muted-foreground">{mainStore.description}</p>
        )}
        <p className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
          {mainStore.city && (
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5" />
              {mainStore.city}
            </span>
          )}
          <span>{t("shop.productsCount", { count: products.length })}</span>
          <span>{t("shop.sellersCount", { count: sellers })}</span>
        </p>
      </div>
      {!compact && (
        <Button asChild size="lg" className="rounded-full">
          <Link to="/shop">
            {t("shop.shopStore", { store: mainStore.name })} <ArrowRight className="ml-1 h-4 w-4" />
          </Link>
        </Button>
      )}
    </div>
  );
}
