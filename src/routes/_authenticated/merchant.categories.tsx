import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { useMerchantData } from "@/hooks/useMerchantData";
import { useStore } from "@/context/StoreContext";
import { PageTitle } from "@/components/dashboard/DashboardShell";
import { ProductImage } from "@/components/products/ProductImage";
import type { CategoryId } from "@/types/product";
import { useI18n } from "@/i18n/I18nProvider";
import { categoryName } from "@/i18n/helpers";

export const Route = createFileRoute("/_authenticated/merchant/categories")({
  component: Categories,
});

function Categories() {
  const d = useMerchantData();
  const { upsertProduct, categories } = useStore();
  const { t, tx } = useI18n();
  const allowed = d.merchant?.categories ?? [];

  const assign = async (productId: string, cat: string) => {
    const p = d.products.find((x) => x.id === productId);
    if (!p) return;
    if (!allowed.includes(cat as CategoryId)) return toast.error(t("dashboard.categoryNotAllowed"));
    const r = await upsertProduct({ ...p, category: cat as CategoryId }, false);
    if (r.ok) toast.success(t("dashboard.categoryUpdated"));
    else toast.error(tx(r.error));
  };

  return (
    <>
      <PageTitle title={t("account.nav_categories")} sub={t("dashboard.categoriesSub")} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {categories.map((c) => {
          const ok = allowed.includes(c.id);
          return (
            <div
              key={c.id}
              className={`rounded-2xl border p-4 ${ok ? "border-primary bg-primary-soft" : "opacity-60"}`}
            >
              <ProductImage src={c.image} alt="" className="mb-2 aspect-video w-full rounded-lg" />
              <p className="font-semibold">{categoryName(t, c.id, c.name)}</p>
              <p className="text-xs text-muted-foreground">
                {ok
                  ? t("dashboard.ofYourProducts", {
                      count: d.products.filter((p) => p.category === c.id).length,
                    })
                  : t("dashboard.notApproved")}
              </p>
            </div>
          );
        })}
      </div>
      <h2 className="mb-3 mt-8 font-semibold">{t("dashboard.assignCategories")}</h2>
      <div className="divide-y rounded-2xl border bg-card">
        {d.products.map((p) => (
          <div key={p.id} className="flex items-center justify-between gap-3 p-3 text-sm">
            <span className="min-w-0">{p.name}</span>
            <select
              aria-label={t("dashboard.categoryFor", { name: p.name })}
              value={p.category}
              onChange={(e) => assign(p.id, e.target.value)}
              className="h-8 rounded-md border border-input bg-background px-2"
            >
              {categories
                .filter((c) => allowed.includes(c.id))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {categoryName(t, c.id, c.name)}
                  </option>
                ))}
            </select>
          </div>
        ))}
      </div>
    </>
  );
}
