import { useMemo, useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowRight,
  Compass,
  Layers,
  Loader2,
  Mail,
  PackageCheck,
  PackageSearch,
  RefreshCw,
  ShieldCheck,
  Store,
} from "lucide-react";
import { toast } from "sonner";
import heroShowcase from "@/assets/images/yosti_hero_showcase_1796149644125.jpg";
import brandExperience from "@/assets/images/yosti_brand_experience_1796149644919.jpg";
import promoEditorial from "@/assets/images/yosti_promo_editorial_1796149644991.jpg";
import heroMerchant from "@/assets/images/yosti_merchant_studio_1796149646363.jpg";
import { useStore } from "@/context/StoreContext";
import { ProductGrid } from "@/components/products/ProductCard";
import { ProductImage } from "@/components/products/ProductImage";
import { EmptyState } from "@/components/common/EmptyState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n/I18nProvider";
import { categoryDescription, categoryName } from "@/i18n/helpers";
import { subscribeNewsletter } from "@/lib/newsletter.functions";

export const Route = createFileRoute("/_authenticated/")({
  head: () => ({
    meta: [
      { title: "Yosti Store — Everything You Love, All in One Place." },
      {
        name: "description",
        content:
          "Discover amazing products, explore different categories, and enjoy a seamless shopping experience with Yosti Store.",
      },
      { property: "og:title", content: "Yosti Store — Everything You Love, All in One Place." },
      {
        property: "og:description",
        content:
          "Discover amazing products, explore different categories, and enjoy a seamless shopping experience with Yosti Store.",
      },
    ],
  }),
  component: Home,
});

function Section({
  id,
  title,
  sub,
  link,
  children,
}: {
  id?: string;
  title: string;
  sub?: string;
  link?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="container-page mt-16 scroll-mt-20 sm:mt-20">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h2>
          {sub && <p className="mt-1.5 text-sm text-muted-foreground sm:text-base">{sub}</p>}
        </div>
        {link}
      </div>
      {children}
    </section>
  );
}

function ViewAll({ sort }: { sort?: "newest" | "rating" }) {
  const { t } = useI18n();
  return (
    <Link
      to="/shop"
      search={sort ? { sort } : undefined}
      className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-semibold text-primary transition-colors hover:underline"
    >
      {t("shop.viewAll")} <ArrowRight className="h-4 w-4" />
    </Link>
  );
}

function ProductSkeletonGrid({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="overflow-hidden rounded-2xl border border-border/60 bg-card">
          <div className="aspect-square animate-pulse bg-muted" />
          <div className="space-y-2.5 p-4">
            <div className="h-3 w-2/3 animate-pulse rounded bg-muted" />
            <div className="h-4 w-5/6 animate-pulse rounded bg-muted" />
            <div className="h-5 w-1/3 animate-pulse rounded bg-muted" />
            <div className="h-9 w-full animate-pulse rounded-full bg-muted" />
          </div>
        </div>
      ))}
    </div>
  );
}

function Home() {
  const { products, categories, stores, merchants, mainStore, ready, loadError, reload } =
    useStore();
  const { t } = useI18n();

  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [newsletterFeedback, setNewsletterFeedback] = useState<{
    tone: "success" | "info" | "error";
    text: string;
  } | null>(null);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) {
      map.set(p.category, (map.get(p.category) ?? 0) + 1);
    }
    return map;
  }, [products]);

  const featured = useMemo(() => {
    const flagged = products.filter((p) => p.featured).slice(0, 8);
    return flagged.length > 0 ? flagged : products.slice(0, 8);
  }, [products]);

  const newArrivals = useMemo(
    () => [...products].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 4),
    [products],
  );

  const hasReviews = useMemo(() => products.some((p) => p.reviewCount > 0), [products]);
  const popularProducts = useMemo(
    () =>
      hasReviews
        ? [...products]
            .filter((p) => p.reviewCount > 0)
            .sort((a, b) => b.reviewCount - a.reviewCount || b.rating - a.rating)
            .slice(0, 4)
        : [],
    [products, hasReviews],
  );

  const activeMerchantStores = useMemo(
    () =>
      stores.filter((s) => {
        if (s.isMain) return false;
        const m = merchants.find((x) => x.id === s.merchantId);
        return s.status === "active" && (!m || (m.approved && m.status === "active"));
      }),
    [stores, merchants],
  );

  const subscribe = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(trimmed)) {
      const msg = t("shop.subscribeInvalid");
      setNewsletterFeedback({ tone: "error", text: msg });
      toast.error(msg);
      return;
    }

    setSubmitting(true);
    setNewsletterFeedback(null);
    try {
      const res = await subscribeNewsletter({ data: { email: trimmed } });
      if (res.alreadySubscribed) {
        const msg = t("shop.newsletterAlready");
        setNewsletterFeedback({ tone: "info", text: msg });
        toast.info(msg);
      } else {
        const msg = t("shop.newsletterSubscribed", { email: trimmed });
        setNewsletterFeedback({ tone: "success", text: msg });
        toast.success(msg);
        setEmail("");
      }
    } catch {
      const msg = t("shop.newsletterFailed");
      setNewsletterFeedback({ tone: "error", text: msg });
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const renderShowcaseBody = (items: typeof products, skeletonCount: number) => {
    if (!ready && !loadError) {
      return <ProductSkeletonGrid count={skeletonCount} />;
    }
    if (loadError) {
      return (
        <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-border/80 bg-card p-10 text-center">
          <AlertCircle className="h-8 w-8 text-destructive" />
          <p className="text-sm text-muted-foreground">{t("shop.productsLoadError")}</p>
          <Button
            variant="outline"
            size="sm"
            className="rounded-full"
            onClick={() => {
              void reload();
            }}
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            {t("shop.retryLoad")}
          </Button>
        </div>
      );
    }
    if (items.length === 0) {
      return <EmptyState icon={PackageSearch} title={t("shop.noProductsInSection")} text="" />;
    }
    return <ProductGrid products={items} />;
  };

  const benefits = [
    {
      icon: Layers,
      title: t("shop.benefitChoicesTitle"),
      desc: t("shop.benefitChoicesDesc"),
    },
    {
      icon: ShieldCheck,
      title: t("shop.benefitMerchantsTitle"),
      desc: t("shop.benefitMerchantsDesc"),
    },
    {
      icon: Compass,
      title: t("shop.benefitShoppingTitle"),
      desc: t("shop.benefitShoppingDesc"),
    },
    {
      icon: PackageCheck,
      title: t("shop.benefitExperienceTitle"),
      desc: t("shop.benefitExperienceDesc"),
    },
  ];

  return (
    <>
      {/* 1. Full-width Dark Studio Hero */}
      <section className="relative overflow-hidden bg-[#0a0f0c] text-white">
        <img
          src={heroShowcase}
          alt={t("shop.heroImageAlt")}
          loading="eager"
          width={1600}
          height={900}
          className="absolute inset-0 h-full w-full object-cover object-center opacity-75 sm:object-right"
        />
        <div
          aria-hidden
          className="absolute inset-0 bg-[radial-gradient(65rem_40rem_at_12%_20%,rgba(30,215,96,0.22),transparent_58%)]"
        />
        <div
          aria-hidden
          className="absolute inset-0 bg-gradient-to-r from-[#080b09]/95 via-[#080b09]/80 to-[#080b09]/25"
        />
        <div
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-background to-transparent"
        />

        <div className="container-page relative py-20 sm:py-28 lg:py-36">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#1ed760]">
              {mainStore?.name ?? "Yosti Store"}
            </p>
            <h1 className="mt-4 text-4xl font-extrabold leading-[1.06] tracking-tight text-white sm:text-6xl">
              {t("shop.heroHeadline")}
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-white/80 sm:text-lg">
              {t("shop.heroSupporting")}
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <Button
                asChild
                size="lg"
                className="h-12 rounded-full bg-[#1ed760] px-7 text-sm font-bold text-[#07140b] shadow-lg transition hover:bg-[#22e568]"
              >
                <Link to="/shop">
                  {t("shop.exploreProducts")}
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Link>
              </Button>
              <Button
                asChild
                size="lg"
                variant="outline"
                className="h-12 rounded-full border-white/30 bg-white/10 px-7 text-sm font-semibold text-white backdrop-blur-md transition hover:border-white/50 hover:bg-white/20 hover:text-white"
              >
                <Link to="/" hash="categories">
                  {t("shop.discoverCategories")}
                </Link>
              </Button>
            </div>

            {ready && products.length > 0 && (
              <p className="tabular-nums mt-8 text-xs font-medium tracking-wide text-white/70 sm:text-sm">
                {t("shop.productsCount", { count: products.length })} · {categories.length}{" "}
                {t("common.navCategories")}
                {activeMerchantStores.length > 0 &&
                  ` · ${t("shop.sellersCount", { count: activeMerchantStores.length })}`}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* 2. Shop by Category */}
      <Section id="categories" title={t("shop.shopByCategory")} sub={t("shop.shopByCategorySub")}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5">
          {categories.map((c) => {
            const count = categoryCounts.get(c.id) ?? 0;
            return (
              <Link
                key={c.id}
                to="/shop"
                search={{ category: c.id }}
                className="group flex flex-col overflow-hidden rounded-2xl border border-border/80 bg-card transition duration-300 hover:-translate-y-1 hover:border-primary/40 hover:shadow-lift"
              >
                <div className="aspect-[4/3] overflow-hidden bg-secondary/50">
                  <ProductImage
                    src={c.image}
                    alt={categoryName(t, c.id, c.name)}
                    className="h-full w-full transition duration-500 group-hover:scale-105"
                  />
                </div>
                <div className="flex flex-1 flex-col gap-1 p-3.5">
                  <p className="font-semibold leading-snug text-card-foreground transition-colors group-hover:text-primary">
                    {categoryName(t, c.id, c.name)}
                  </p>
                  <p className="line-clamp-2 text-xs text-muted-foreground">
                    {categoryDescription(t, c.id, c.description)}
                  </p>
                  {ready && (
                    <p className="tabular-nums mt-auto pt-1.5 text-xs font-medium text-primary">
                      {t("shop.productsCount", { count })}
                    </p>
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      </Section>

      {/* 3. Featured Products */}
      <Section
        title={t("shop.featuredProducts")}
        sub={t("shop.featuredProductsSub")}
        link={<ViewAll />}
      >
        {renderShowcaseBody(featured, 8)}
      </Section>

      {/* 4. New Arrivals */}
      <Section
        title={t("shop.newArrivals")}
        sub={t("shop.newArrivalsSub")}
        link={<ViewAll sort="newest" />}
      >
        {renderShowcaseBody(newArrivals, 4)}
      </Section>

      {/* 5. Popular Products (only rendered when real review data exists) */}
      {hasReviews && popularProducts.length > 0 && (
        <Section
          title={t("shop.popularProducts")}
          sub={t("shop.popularProductsSub")}
          link={<ViewAll sort="rating" />}
        >
          <ProductGrid products={popularProducts} />
        </Section>
      )}

      {/* 6. Yosti Store Brand Section & Active Merchants */}
      <section id="about" className="container-page mt-16 scroll-mt-20 sm:mt-24">
        <div className="grid items-center gap-8 overflow-hidden rounded-3xl border border-border/80 bg-card p-6 shadow-card sm:p-10 lg:grid-cols-[1.05fr_1fr] lg:p-12">
          <div className="space-y-5">
            <div className="flex items-center gap-3.5">
              <img
                src={mainStore?.logo || "/images/yosti-store-logo.jpg"}
                alt={t("shop.storeLogoAlt", { store: mainStore?.name ?? "Yosti Store" })}
                className="h-14 w-14 rounded-2xl border border-border/70 object-cover shadow-sm"
              />
              <div>
                <p className="text-xs font-semibold uppercase tracking-widest text-primary">
                  {t("shop.mainStore")}
                </p>
                <p className="font-display text-lg font-bold">{mainStore?.name ?? "Yosti Store"}</p>
              </div>
            </div>

            <h2 className="text-3xl font-extrabold tracking-tight sm:text-4xl">
              {t("shop.brandSectionTitle")}
            </h2>
            <p className="max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
              {t("shop.brandSectionDesc")}
            </p>

            {ready && products.length > 0 && (
              <p className="tabular-nums text-xs font-medium text-muted-foreground sm:text-sm">
                {mainStore?.city ? `${mainStore.city} · ` : ""}
                {t("shop.productsCount", { count: products.length })} ·{" "}
                {t("shop.sellersCount", {
                  count: new Set(products.map((p) => p.merchantId)).size,
                })}
              </p>
            )}

            <div className="pt-1">
              <Button asChild size="lg" className="rounded-full px-7 font-semibold">
                <Link to="/shop">
                  {t("shop.exploreStore")}
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Link>
              </Button>
            </div>
          </div>

          <div className="relative aspect-[16/10] overflow-hidden rounded-2xl border border-border/60 bg-secondary">
            <img
              src={brandExperience}
              alt={mainStore?.name ?? "Yosti Store"}
              loading="lazy"
              className="h-full w-full object-cover"
            />
          </div>
        </div>

        {activeMerchantStores.length > 0 && (
          <div className="mt-8">
            <div className="mb-4 flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-foreground">{t("shop.sellersInStore")}</p>
              <span className="tabular-nums text-xs text-muted-foreground">
                {t("shop.sellersCount", { count: activeMerchantStores.length })}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {activeMerchantStores.map((s) => (
                <Link
                  key={s.merchantId}
                  to="/shop"
                  search={{ merchant: s.merchantId }}
                  className="group flex items-center gap-3 rounded-2xl border border-border/80 bg-card p-3.5 transition hover:border-primary/40 hover:shadow-card"
                >
                  <ProductImage
                    src={s.logo}
                    alt={s.name}
                    className="h-11 w-11 shrink-0 rounded-full border border-border/60"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-card-foreground group-hover:text-primary">
                      {s.name}
                    </p>
                    <p className="tabular-nums truncate text-xs text-muted-foreground">
                      {t("shop.cityProducts", {
                        city: s.city,
                        count: products.filter((p) => p.merchantId === s.merchantId).length,
                      })}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 7. Promotional Editorial Banner (zero fake discounts/timers) */}
      <section className="container-page mt-16 sm:mt-20">
        <div className="relative overflow-hidden rounded-3xl bg-[#0d120f] text-white shadow-card">
          <img
            src={promoEditorial}
            alt={t("shop.promoBannerTitle")}
            loading="lazy"
            width={1600}
            height={900}
            className="absolute inset-0 h-full w-full object-cover opacity-75"
          />
          <div
            aria-hidden
            className="absolute inset-0 bg-gradient-to-r from-[#080b09]/95 via-[#080b09]/75 to-[#080b09]/25"
          />
          <div className="relative max-w-xl px-6 py-14 sm:px-12 sm:py-20">
            <h2 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
              {t("shop.promoBannerTitle")}
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-white/80 sm:text-base">
              {t("shop.promoBannerText")}
            </p>
            <Button
              asChild
              size="lg"
              className="mt-7 h-11 rounded-full bg-[#1ed760] px-7 font-bold text-[#07140b] hover:bg-[#22e568]"
            >
              <Link to="/shop">
                {t("shop.startShopping")}
                <ArrowRight className="ml-2 h-4 w-4" />
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* 8. Why Shop with Yosti Store? */}
      <Section id="why-yosti" title={t("shop.whyTitle")} sub={t("shop.whySub")}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {benefits.map((b) => (
            <div
              key={b.title}
              className="group rounded-2xl border border-border/80 bg-card p-6 transition duration-300 hover:-translate-y-1 hover:border-primary/40 hover:shadow-lift"
            >
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-soft text-primary transition-transform duration-300 group-hover:scale-105">
                <b.icon className="h-5 w-5" />
              </div>
              <h3 className="mt-4 text-base font-bold text-card-foreground">{b.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{b.desc}</p>
            </div>
          ))}
        </div>
      </Section>

      {/* 9. Merchant Invitation Section */}
      <section className="container-page mt-16 sm:mt-20">
        <div className="grid items-center gap-8 overflow-hidden rounded-3xl border border-border/80 bg-gradient-to-br from-card via-card to-primary-soft/30 p-6 shadow-card sm:p-10 lg:grid-cols-[1fr_0.95fr] lg:p-12">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-primary">
              <Store className="h-4 w-4" />
              {t("common.businessSection")}
            </div>
            <h2 className="text-3xl font-extrabold tracking-tight sm:text-4xl">
              {t("shop.merchantInviteTitle")}
            </h2>
            <p className="max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
              {t("shop.merchantInviteDesc")}
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground/90">
              {t("shop.merchantApprovalNote")}
            </p>
            <div className="pt-2">
              <Button asChild size="lg" className="rounded-full px-7 font-semibold">
                <Link to="/register" search={{ role: "merchant" }}>
                  {t("shop.becomeMerchant")}
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Link>
              </Button>
            </div>
          </div>

          <div className="aspect-[4/3] overflow-hidden rounded-2xl border border-border/60 bg-secondary">
            <img
              src={heroMerchant}
              alt={t("shop.becomeMerchant")}
              loading="lazy"
              className="h-full w-full object-cover"
            />
          </div>
        </div>
      </section>

      {/* 10. Newsletter Section (real backend persistence) */}
      <section id="contact" className="container-page mt-16 scroll-mt-20 sm:mt-20">
        <div className="relative overflow-hidden rounded-3xl border border-border/80 bg-card px-6 py-12 text-center shadow-card sm:px-12 sm:py-16">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(40rem_20rem_at_50%_0%,oklch(0.75_0.16_150/0.14),transparent_70%)]"
          />
          <div className="relative mx-auto max-w-xl space-y-4">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-primary-soft text-primary">
              <Mail className="h-5 w-5" />
            </div>
            <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
              {t("shop.newsletterSectionTitle")}
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
              {t("shop.newsletterSectionDesc")}
            </p>

            <form
              onSubmit={subscribe}
              noValidate
              className="mx-auto mt-6 flex w-full max-w-md flex-col gap-2.5 sm:flex-row"
            >
              <Input
                aria-label={t("auth.email")}
                type="email"
                value={email}
                disabled={submitting}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="h-11 flex-1 rounded-full border-border bg-secondary/70 px-5"
              />
              <Button
                type="submit"
                size="lg"
                disabled={submitting}
                className="h-11 shrink-0 rounded-full px-7 font-semibold"
              >
                {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t("shop.subscribe")}
              </Button>
            </form>

            {newsletterFeedback && (
              <p
                role={newsletterFeedback.tone === "error" ? "alert" : "status"}
                className={
                  newsletterFeedback.tone === "error"
                    ? "text-sm font-medium text-destructive"
                    : newsletterFeedback.tone === "info"
                      ? "text-sm font-medium text-muted-foreground"
                      : "text-sm font-medium text-primary"
                }
              >
                {newsletterFeedback.text}
              </p>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
