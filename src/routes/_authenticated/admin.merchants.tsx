import { useCallback, useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { BarChart3, Check, MessageSquare, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/context/StoreContext";
import type { Result } from "@/services/dataService";
import type { ReviewOutcome } from "@/lib/merchantReview.functions";
import { fetchMerchantSalesStats, openConversation } from "@/services/messagingService";
import type { MerchantSalesStat } from "@/types/messaging";
import { MainStoreEditor } from "@/components/forms/MainStoreEditor";
import { PageTitle, StatusPill } from "@/components/dashboard/DashboardShell";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { ProductImage } from "@/components/products/ProductImage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/i18n/I18nProvider";
import { formatDate, formatPrice } from "@/utils/format";

export const Route = createFileRoute("/_authenticated/admin/merchants")({
  component: AdminMerchants,
});

function AdminMerchants() {
  const {
    merchants,
    stores,
    allProducts,
    allCategories,
    orders,
    reviewMerchant,
    setMerchantActive,
    setStoreStatus,
  } = useStore();
  const { t, tx } = useI18n();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [stats, setStats] = useState<MerchantSalesStat[]>([]);
  const [detailTarget, setDetailTarget] = useState<MerchantSalesStat | null>(null);
  const [chatBusyId, setChatBusyId] = useState<string | null>(null);

  const loadStats = useCallback(async () => {
    const res = await fetchMerchantSalesStats();
    if (res.ok) setStats(res.data);
  }, []);

  useEffect(() => {
    void loadStats();
  }, [loadStats, merchants.length, allProducts.length, orders.length]);

  const statsByMerchant = new Map(stats.map((s) => [s.merchantId, s]));

  const list = merchants.filter((m) => {
    const s = stores.find((x) => x.merchantId === m.id);
    return (m.ownerName + m.email + (s?.name ?? "")).toLowerCase().includes(q.toLowerCase());
  });
  const pending = list.filter((m) => m.reviewStatus === "pending");
  const rejected = list.filter((m) => m.reviewStatus === "rejected");
  const reviewed = list.filter((m) => m.reviewStatus === "approved");

  const act = async (p: Promise<Result>, ok: string) => {
    const r = await p;
    if (r.ok) {
      toast.success(ok);
      void loadStats();
    } else toast.error(tx(r.error));
  };
  const emailNote: Record<string, string> = {
    sent: "Email sent to the merchant.",
    suppressed: "The merchant's address has unsubscribed or bounced before, so no email was sent.",
    failed: "The email could not be sent — the decision is saved.",
    not_configured: "Email sending isn't set up yet, so no email was sent.",
  };
  const review = async (id: string, decision: "approved" | "rejected") => {
    const r: ReviewOutcome = await reviewMerchant(id, decision);
    if (!r.ok) return toast.error(r.error);
    if (!r.changed)
      return toast.info(
        `This merchant is already ${decision}. Nothing changed and no email was sent.`,
      );
    void loadStats();
    const msg = decision === "approved" ? "Merchant approved — store is live" : "Merchant rejected";
    if (r.email === "sent") toast.success(msg, { description: emailNote.sent });
    else toast.warning(msg, { description: emailNote[r.email] });
  };

  const openChat = async (merchantId: string) => {
    setChatBusyId(merchantId);
    const res = await openConversation({ type: "merchant_admin", merchantId });
    setChatBusyId(null);
    if (!res.ok) {
      toast.error(tx(res.error));
      return;
    }
    await navigate({ to: "/messages", search: { conversation: res.data.id } as never });
  };

  const statFor = (m: (typeof merchants)[number]): MerchantSalesStat => {
    const existing = statsByMerchant.get(m.id);
    if (existing) return existing;
    const s = stores.find((x) => x.merchantId === m.id);
    const mProds = allProducts.filter((p) => p.merchantId === m.id);
    return {
      merchantId: m.id,
      storeName: s?.name ?? m.ownerName,
      ownerName: m.ownerName,
      ownerUserId: m.ownerUserId,
      email: m.email,
      reviewStatus: m.reviewStatus,
      accountStatus: m.status,
      totalProducts: mProds.length,
      approvedProducts: mProds.filter((p) => (p.approvalStatus ?? "approved") === "approved")
        .length,
      pendingProducts: mProds.filter((p) => p.approvalStatus === "pending").length,
      rejectedProducts: mProds.filter((p) => p.approvalStatus === "rejected").length,
      unitsSold: mProds.reduce((sum, p) => sum + (p.unitsSold ?? 0), 0),
      unitsDelivered: mProds.reduce((sum, p) => sum + (p.unitsDelivered ?? 0), 0),
      completedOrders: 0,
      totalRevenue: 0,
      joinedAt: m.joinedAt,
    };
  };

  return (
    <>
      <PageTitle title={t("account.nav_merchantsStores")} sub={t("dashboard.merchantsAdminSub")} />
      <MainStoreEditor />
      <Input
        aria-label="Search merchants"
        placeholder={t("dashboard.searchPlaceholder")}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        className="mb-6 max-w-xs"
      />

      <h2 className="mb-3 font-semibold">
        {t("dashboard.awaitingApproval")} ({pending.length})
      </h2>
      {pending.length === 0 ? (
        <p className="mb-8 rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          {t("dashboard.noPendingMerchants")}
        </p>
      ) : (
        <div className="mb-8 space-y-3">
          {pending.map((m) => {
            const s = stores.find((x) => x.merchantId === m.id);
            return (
              <div
                key={m.id}
                className="flex flex-wrap items-center gap-4 rounded-2xl border border-primary/40 bg-card p-4"
              >
                <div className="min-w-48 flex-1">
                  <p className="font-semibold">{s?.name ?? m.ownerName}</p>
                  <p className="text-xs text-muted-foreground">
                    {m.ownerName} · {m.email} · {formatDate(m.joinedAt)}
                  </p>
                </div>
                {m.ownerUserId && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={chatBusyId === m.id}
                    onClick={() => void openChat(m.id)}
                  >
                    <MessageSquare className="mr-1.5 h-3.5 w-3.5" />
                    {t("messaging.chat")}
                  </Button>
                )}
                <Button size="sm" onClick={() => review(m.id, "approved")}>
                  <Check className="h-4 w-4" />
                  {t("shop.approve")}
                </Button>
                <ConfirmDialog
                  trigger={
                    <Button size="sm" variant="outline">
                      <X className="h-4 w-4" />
                      {t("shop.reject")}
                    </Button>
                  }
                  title="Reject this merchant?"
                  description="They can keep shopping but cannot sell. They'll get an email, and you can approve them later."
                  confirmLabel={t("shop.reject")}
                  onConfirm={() => review(m.id, "rejected")}
                />
              </div>
            );
          })}
        </div>
      )}

      {rejected.length > 0 && (
        <>
          <h2 className="mb-3 font-semibold">
            {t("common.status_rejected")} ({rejected.length})
          </h2>
          <div className="mb-8 space-y-3">
            {rejected.map((m) => {
              const s = stores.find((x) => x.merchantId === m.id);
              return (
                <div
                  key={m.id}
                  className="flex flex-wrap items-center gap-4 rounded-2xl border bg-card p-4"
                >
                  <div className="min-w-48 flex-1">
                    <p className="font-semibold">{s?.name ?? m.ownerName}</p>
                    <p className="text-xs text-muted-foreground">
                      {m.ownerName} · {m.email}
                      {m.reviewedAt ? ` · ${formatDate(m.reviewedAt)}` : ""}
                    </p>
                  </div>
                  <StatusPill status="rejected" />
                  {m.ownerUserId && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={chatBusyId === m.id}
                      onClick={() => void openChat(m.id)}
                    >
                      <MessageSquare className="mr-1.5 h-3.5 w-3.5" />
                      {t("messaging.chat")}
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={() => review(m.id, "approved")}>
                    <RotateCcw className="h-4 w-4" />
                    Approve instead
                  </Button>
                </div>
              );
            })}
          </div>
        </>
      )}

      <h2 className="mb-3 font-semibold">
        {t("dashboard.approvedMerchants")} ({reviewed.length})
      </h2>
      <div className="space-y-3">
        {reviewed.map((m) => {
          const s = stores.find((x) => x.merchantId === m.id);
          const storeStatus = s?.status ?? "active";
          const ms = statFor(m);
          return (
            <div
              key={m.id}
              className="flex flex-wrap items-center gap-4 rounded-2xl border bg-card p-4"
            >
              {s && <ProductImage src={s.logo} alt="" className="h-12 w-12 rounded-full" />}
              <div className="min-w-52 flex-1">
                <p className="font-semibold">
                  {s?.name}
                  {s?.isMain && (
                    <span className="ml-2 rounded-full bg-primary/15 px-2 py-0.5 text-xs text-primary">
                      {t("shop.mainStore")}
                    </span>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  {m.ownerName} · {m.email} ·{" "}
                  {m.categories
                    .map((c) => allCategories.find((x) => x.id === c)?.name ?? c)
                    .join(", ")}
                </p>
                <div className="tabular-nums mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span>
                    {t("dashboard.approvedTotalProducts", {
                      approved: ms.approvedProducts,
                      total: ms.totalProducts,
                    })}
                  </span>
                  <span>
                    {t("dashboard.unitsSoldLabel")}:{" "}
                    <strong className="text-foreground">{ms.unitsSold}</strong>
                  </span>
                  <span>
                    {t("dashboard.unitsDeliveredLabel")}:{" "}
                    <strong className="text-foreground">{ms.unitsDelivered}</strong>
                  </span>
                  <span>
                    {t("dashboard.completedOrdersLabel")}:{" "}
                    <strong className="text-foreground">{ms.completedOrders}</strong>
                  </span>
                  <span>
                    {t("dashboard.revenueLabel")}:{" "}
                    <strong className="text-primary">{formatPrice(ms.totalRevenue)}</strong>
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Button size="sm" variant="outline" onClick={() => setDetailTarget(ms)}>
                  <BarChart3 className="mr-1.5 h-3.5 w-3.5" />
                  {t("dashboard.detailsButton")}
                </Button>
                {m.ownerUserId && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={chatBusyId === m.id}
                    onClick={() => void openChat(m.id)}
                  >
                    <MessageSquare className="mr-1.5 h-3.5 w-3.5" />
                    {t("messaging.chat")}
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-muted-foreground">{t("account.merchant")}:</span>
                <StatusPill status={m.status} />
                {m.status === "active" ? (
                  <ConfirmDialog
                    trigger={
                      <Button size="sm" variant="outline">
                        {t("dashboard.suspendButton")}
                      </Button>
                    }
                    title="Suspend this merchant?"
                    description="Their store and products will be hidden and they can't manage orders until reactivated."
                    confirmLabel={t("dashboard.suspendButton")}
                    onConfirm={() => act(setMerchantActive(m.id, false), "Merchant suspended")}
                  />
                ) : (
                  <Button
                    size="sm"
                    onClick={() => act(setMerchantActive(m.id, true), "Merchant activated")}
                  >
                    {t("dashboard.activateButton")}
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-muted-foreground">Store:</span>
                <StatusPill status={storeStatus} />
                {storeStatus === "active" ? (
                  <ConfirmDialog
                    trigger={
                      <Button size="sm" variant="outline">
                        {t("dashboard.hideButton")}
                      </Button>
                    }
                    title="Hide this store?"
                    description="Its products will be hidden from shoppers until reactivated."
                    confirmLabel={t("dashboard.hideButton")}
                    onConfirm={() => act(setStoreStatus(m.id, "suspended"), "Store hidden")}
                  />
                ) : (
                  <Button
                    size="sm"
                    onClick={() => act(setStoreStatus(m.id, "active"), "Store visible again")}
                  >
                    {t("dashboard.showButton")}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <Dialog open={!!detailTarget} onOpenChange={(open) => !open && setDetailTarget(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{detailTarget?.storeName}</DialogTitle>
            <DialogDescription>
              {detailTarget?.ownerName} · {detailTarget?.email}
            </DialogDescription>
          </DialogHeader>
          {detailTarget && (
            <div className="space-y-4 text-sm">
              <div className="tabular-nums grid grid-cols-2 gap-3">
                <div className="rounded-xl border bg-background p-3">
                  <p className="text-xs text-muted-foreground">{t("dashboard.totalProducts")}</p>
                  <p className="mt-1 text-lg font-bold">{detailTarget.totalProducts}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {detailTarget.approvedProducts} {t("common.status_approved")} ·{" "}
                    {detailTarget.pendingProducts} {t("common.status_pending")} ·{" "}
                    {detailTarget.rejectedProducts} {t("common.status_rejected")}
                  </p>
                </div>
                <div className="rounded-xl border bg-background p-3">
                  <p className="text-xs text-muted-foreground">{t("dashboard.revenueLabel")}</p>
                  <p className="mt-1 text-lg font-bold text-primary">
                    {formatPrice(detailTarget.totalRevenue)}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {detailTarget.completedOrders} {t("dashboard.completedOrdersLabel")}
                  </p>
                </div>
                <div className="rounded-xl border bg-background p-3">
                  <p className="text-xs text-muted-foreground">{t("dashboard.unitsSoldLabel")}</p>
                  <p className="mt-1 text-lg font-bold">{detailTarget.unitsSold}</p>
                </div>
                <div className="rounded-xl border bg-background p-3">
                  <p className="text-xs text-muted-foreground">
                    {t("dashboard.unitsDeliveredLabel")}
                  </p>
                  <p className="mt-1 text-lg font-bold">{detailTarget.unitsDelivered}</p>
                </div>
              </div>
              {detailTarget.ownerUserId && (
                <Button
                  className="w-full"
                  onClick={() => {
                    const id = detailTarget.merchantId;
                    setDetailTarget(null);
                    void openChat(id);
                  }}
                >
                  <MessageSquare className="mr-2 h-4 w-4" />
                  {t("messaging.messageMerchant")}
                </Button>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
