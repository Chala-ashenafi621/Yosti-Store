import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useMerchantData } from "@/hooks/useMerchantData";
import { useStore } from "@/context/StoreContext";
import { useI18n } from "@/i18n/I18nProvider";
import { categoryName } from "@/i18n/helpers";
import { PageTitle, StatusPill } from "@/components/dashboard/DashboardShell";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { ProductImage } from "@/components/products/ProductImage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatPrice } from "@/utils/format";

export const Route = createFileRoute("/_authenticated/merchant/products/")({
  component: MerchantProducts,
});

function MerchantProducts() {
  const d = useMerchantData();
  const { deleteProduct, upsertProduct, categories } = useStore();
  const { t, tx } = useI18n();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [approvalFilter, setApprovalFilter] = useState("");
  const list = d.products.filter(
    (p) =>
      p.name.toLowerCase().includes(q.toLowerCase()) &&
      (!cat || p.category === cat) &&
      (!approvalFilter || (p.approvalStatus ?? "approved") === approvalFilter),
  );

  const quick = async (id: string, field: "price" | "stock", raw: string) => {
    const p = d.products.find((x) => x.id === id);
    const n = Number(raw);
    if (!p) return;
    if (!Number.isFinite(n) || (field === "price" ? n <= 0 : n < 0 || !Number.isInteger(n)))
      return toast.error(
        field === "price" ? t("dashboard.invalidPrice") : t("dashboard.invalidStock"),
      );
    if (n === p[field]) return;
    const r = await upsertProduct({ ...p, [field]: n }, false);
    if (r.ok)
      toast.success(field === "price" ? t("dashboard.priceUpdated") : t("dashboard.stockUpdated"));
    else toast.error(tx(r.error));
  };

  return (
    <>
      <PageTitle
        title={t("dashboard.products")}
        sub={t("dashboard.productsInStore", { count: d.products.length })}
        action={
          <Button asChild>
            <Link to="/merchant/products/new">
              <Plus className="mr-1 h-4 w-4" />
              {t("dashboard.addProduct")}
            </Link>
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap gap-3">
        <Input
          aria-label={t("dashboard.searchProducts")}
          placeholder={t("dashboard.searchPlaceholder")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="max-w-xs"
        />
        <select
          aria-label={t("dashboard.filterByCategory")}
          value={cat}
          onChange={(e) => setCat(e.target.value)}
          className="h-9 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">{t("dashboard.allCategories")}</option>
          {categories
            .filter((c) => d.merchant?.categories.includes(c.id))
            .map((c) => (
              <option key={c.id} value={c.id}>
                {categoryName(t, c.id, c.name)}
              </option>
            ))}
        </select>
        <select
          aria-label={t("dashboard.colApproval")}
          value={approvalFilter}
          onChange={(e) => setApprovalFilter(e.target.value)}
          className="h-9 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">{t("shop.allStatuses")}</option>
          <option value="pending">{t("common.status_pending")}</option>
          <option value="approved">{t("common.status_approved")}</option>
          <option value="rejected">{t("common.status_rejected")}</option>
        </select>
      </div>
      <div className="overflow-x-auto rounded-2xl border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-secondary text-left text-xs uppercase text-muted-foreground">
            <tr>
              <th className="p-3">{t("dashboard.colProduct")}</th>
              <th className="p-3">{t("dashboard.colCategory")}</th>
              <th className="p-3">{t("dashboard.colPrice")}</th>
              <th className="p-3">{t("dashboard.colStock")}</th>
              <th className="p-3">{t("dashboard.colSoldDelivered")}</th>
              <th className="p-3">{t("dashboard.colApproval")}</th>
              <th className="p-3">{t("dashboard.colStatus")}</th>
              <th className="p-3 text-right">{t("dashboard.colActions")}</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {list.map((p) => (
              <tr key={p.id}>
                <td className="p-3">
                  <div className="flex items-center gap-3">
                    <ProductImage src={p.image} alt="" className="h-10 w-10 rounded-lg" />
                    <div>
                      <p className="font-medium">{p.name}</p>
                      <p className="text-xs text-muted-foreground">{p.sku}</p>
                    </div>
                  </div>
                </td>
                <td className="p-3">
                  {categoryName(t, p.category, categories.find((c) => c.id === p.category)?.name)}
                </td>
                <td className="p-3">
                  <Input
                    aria-label={t("dashboard.priceOf", { name: p.name })}
                    type="number"
                    defaultValue={p.price}
                    key={`pr-${p.price}`}
                    onBlur={(e) => quick(p.id, "price", e.target.value)}
                    className="h-8 w-24"
                  />
                  <span className="sr-only">{formatPrice(p.price)}</span>
                </td>
                <td className="p-3">
                  <Input
                    aria-label={t("dashboard.stockOf", { name: p.name })}
                    type="number"
                    defaultValue={p.stock}
                    key={`st-${p.stock}`}
                    onBlur={(e) => quick(p.id, "stock", e.target.value)}
                    className="h-8 w-20"
                  />
                </td>
                <td className="tabular-nums p-3 text-xs text-muted-foreground">
                  <span className="font-semibold text-foreground">{p.unitsSold ?? 0}</span> /{" "}
                  <span>{p.unitsDelivered ?? 0}</span>
                </td>
                <td className="p-3">
                  <div className="space-y-1">
                    <StatusPill status={p.approvalStatus ?? "approved"} />
                    {p.approvalNote && (
                      <p
                        className="max-w-[180px] truncate text-[11px] text-muted-foreground"
                        title={p.approvalNote}
                      >
                        {p.approvalNote}
                      </p>
                    )}
                  </div>
                </td>
                <td className="p-3">
                  <StatusPill status={p.status} />
                </td>
                <td className="p-3">
                  <div className="flex justify-end gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      asChild
                      aria-label={t("dashboard.editNamed", { name: p.name })}
                    >
                      <Link to="/merchant/products/$id/edit" params={{ id: p.id }}>
                        <Pencil className="h-4 w-4" />
                      </Link>
                    </Button>
                    <ConfirmDialog
                      trigger={
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={t("dashboard.deleteNamed", { name: p.name })}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      }
                      title={t("dashboard.deleteTitle", { name: p.name })}
                      description={t("dashboard.deleteText")}
                      confirmLabel={t("dashboard.delete")}
                      onConfirm={async () => {
                        const r = await deleteProduct(p.id);
                        if (r.ok) toast.success(t("dashboard.productDeleted"));
                        else toast.error(tx(r.error));
                      }}
                    />
                  </div>
                </td>
              </tr>
            ))}
            {list.length === 0 && (
              <tr>
                <td colSpan={8} className="p-8 text-center text-muted-foreground">
                  {t("dashboard.noProductsMatch")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
