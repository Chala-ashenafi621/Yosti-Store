import { useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/context/StoreContext";
import { reviewProductRpc } from "@/services/dataService";
import type { Product } from "@/types/product";
import { PageTitle, StatusPill } from "@/components/dashboard/DashboardShell";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { ProductImage } from "@/components/products/ProductImage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/i18n/I18nProvider";
import { formatPrice } from "@/utils/format";

export const Route = createFileRoute("/_authenticated/admin/products/")({
  component: AdminProducts,
});

const PAGE = 25;

function AdminProducts() {
  const { allProducts, allCategories, stores, deleteProduct, reload } = useStore();
  const { t, tx } = useI18n();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [merchant, setMerchant] = useState("");
  const [approvalFilter, setApprovalFilter] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<Product | null>(null);
  const [rejectNote, setRejectNote] = useState("");

  const pendingCount = allProducts.filter(
    (p) => (p.approvalStatus ?? "approved") === "pending",
  ).length;

  const list = allProducts.filter(
    (p) =>
      p.name.toLowerCase().includes(q.toLowerCase()) &&
      (!cat || p.category === cat) &&
      (!merchant || p.merchantId === merchant) &&
      (!approvalFilter || (p.approvalStatus ?? "approved") === approvalFilter),
  );

  const handleReview = async (
    productId: string,
    decision: "approved" | "rejected",
    note?: string,
  ) => {
    setBusyId(productId);
    const res = await reviewProductRpc(productId, decision, note);
    setBusyId(null);
    if (!res.ok) {
      toast.error(tx(res.error));
      return false;
    }
    toast.success(
      decision === "approved"
        ? t("dashboard.productApprovedToast")
        : t("dashboard.productRejectedToast"),
    );
    await reload();
    return true;
  };

  const submitReject = async (e: FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    const ok = await handleReview(rejectTarget.id, "rejected", rejectNote.trim());
    if (ok) {
      setRejectTarget(null);
      setRejectNote("");
    }
  };

  return (
    <>
      <PageTitle
        title={t("dashboard.allProductsTitle")}
        sub={`${list.length} / ${allProducts.length} · ${pendingCount} ${t("common.status_pending")}`}
        action={
          <Button asChild>
            <Link to="/admin/products/new">
              <Plus className="mr-1 h-4 w-4" />
              {t("dashboard.addProduct")}
            </Link>
          </Button>
        }
      />

      {pendingCount > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
          <p className="font-medium">
            {t("dashboard.pendingProductsBanner", { count: pendingCount })}
          </p>
          <Button
            size="sm"
            variant={approvalFilter === "pending" ? "default" : "outline"}
            onClick={() => setApprovalFilter(approvalFilter === "pending" ? "" : "pending")}
          >
            {approvalFilter === "pending"
              ? t("shop.allStatuses")
              : t("dashboard.reviewPendingProducts")}
          </Button>
        </div>
      )}

      <div className="mb-4 flex flex-wrap gap-3">
        <Input
          aria-label={t("dashboard.searchProducts")}
          placeholder={t("dashboard.searchPlaceholder")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="max-w-xs"
        />
        <select
          aria-label={t("dashboard.colCategory")}
          value={cat}
          onChange={(e) => setCat(e.target.value)}
          className="h-9 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">{t("dashboard.allCategories")}</option>
          {allCategories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          aria-label={t("dashboard.colMerchant")}
          value={merchant}
          onChange={(e) => setMerchant(e.target.value)}
          className="h-9 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">{t("shop.allSellers")}</option>
          {stores.map((s) => (
            <option key={s.merchantId} value={s.merchantId}>
              {s.name}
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
              <th className="p-3">{t("dashboard.colMerchant")}</th>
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
            {list.slice(0, shown).map((p) => {
              const appr = p.approvalStatus ?? "approved";
              return (
                <tr key={p.id}>
                  <td className="p-3">
                    <Link
                      to="/product/$id"
                      params={{ id: p.id }}
                      className="flex items-center gap-3 hover:text-primary"
                    >
                      <ProductImage src={p.image} alt="" className="h-9 w-9 rounded-lg" />
                      <span className="font-medium">{p.name}</span>
                    </Link>
                  </td>
                  <td className="p-3">{p.merchantName}</td>
                  <td className="p-3">
                    {allCategories.find((c) => c.id === p.category)?.name ?? p.category}
                  </td>
                  <td className="tabular-nums p-3">{formatPrice(p.price)}</td>
                  <td className="tabular-nums p-3">{p.stock}</td>
                  <td className="tabular-nums p-3 text-xs text-muted-foreground">
                    <span className="font-semibold text-foreground">{p.unitsSold ?? 0}</span> /{" "}
                    <span>{p.unitsDelivered ?? 0}</span>
                  </td>
                  <td className="p-3">
                    <div className="space-y-1">
                      <StatusPill status={appr} />
                      {p.approvalNote && (
                        <p
                          className="max-w-[160px] truncate text-[11px] text-muted-foreground"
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
                  <td className="p-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      {appr !== "approved" && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === p.id}
                          aria-label={`${t("shop.approve")} ${p.name}`}
                          onClick={() => void handleReview(p.id, "approved")}
                        >
                          {busyId === p.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Check className="h-3.5 w-3.5 text-primary" />
                          )}
                          {t("shop.approve")}
                        </Button>
                      )}
                      {appr !== "rejected" && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === p.id}
                          aria-label={`${t("shop.reject")} ${p.name}`}
                          onClick={() => {
                            setRejectTarget(p);
                            setRejectNote(p.approvalNote ?? "");
                          }}
                        >
                          <X className="h-3.5 w-3.5 text-destructive" />
                          {t("shop.reject")}
                        </Button>
                      )}
                      <Button
                        size="icon"
                        variant="ghost"
                        asChild
                        aria-label={t("dashboard.editNamed", { name: p.name })}
                      >
                        <Link to="/admin/products/$id/edit" params={{ id: p.id }}>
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
                        description={t("dashboard.deleteTextAdmin")}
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
              );
            })}
            {list.length === 0 && (
              <tr>
                <td colSpan={9} className="p-8 text-center text-muted-foreground">
                  {t("dashboard.noProductsMatch")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {shown < list.length && (
        <div className="mt-4 text-center">
          <Button variant="outline" onClick={() => setShown((n) => n + PAGE)}>
            {t("shop.loadMore", { count: list.length - shown })}
          </Button>
        </div>
      )}

      <Dialog open={!!rejectTarget} onOpenChange={(o) => !o && setRejectTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("dashboard.rejectProductTitle")}</DialogTitle>
            <DialogDescription>{rejectTarget?.name}</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitReject} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="reject-product-note">{t("dashboard.rejectReasonLabel")}</Label>
              <Textarea
                id="reject-product-note"
                rows={3}
                maxLength={500}
                placeholder={t("dashboard.rejectReasonPlaceholder")}
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRejectTarget(null)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" variant="destructive" disabled={busyId === rejectTarget?.id}>
                {busyId === rejectTarget?.id && <Loader2 className="h-4 w-4 animate-spin" />}
                {t("shop.reject")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
