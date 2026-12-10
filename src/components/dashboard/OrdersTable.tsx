import { useState } from "react";
import { Check, ChevronDown, ChevronUp, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import type { Order, OrderItemStatus, OrderStatus } from "@/types/order";
import { ORDER_STATUSES } from "@/types/order";
import { useI18n } from "@/i18n/I18nProvider";
import { orderStatusLabel, statusLabel } from "@/i18n/helpers";
import type { Result } from "@/services/dataService";
import { StatusPill } from "./DashboardShell";
import { ProductImage } from "@/components/products/ProductImage";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { formatDate, formatPrice } from "@/utils/format";

type Props = {
  orders: (Order & { merchantTotal?: number })[];
  /** merchant: manage own items only. admin: whole order + any item. */
  mode: "merchant" | "admin";
  onItemStatus: (itemId: string, s: OrderItemStatus) => Promise<Result>;
  onOrderStatus?: (orderId: string, s: OrderStatus) => Promise<Result>;
};

const VALID_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ["pending", "processing", "shipped", "delivered", "cancelled"],
  processing: ["processing", "shipped", "delivered", "cancelled"],
  shipped: ["shipped", "delivered", "cancelled"],
  delivered: ["delivered"],
  cancelled: ["cancelled"],
};

const VALID_ITEM_TRANSITIONS: Record<OrderItemStatus, OrderItemStatus[]> = {
  pending: ["pending", "approved", "processing", "shipped", "delivered", "rejected", "cancelled"],
  approved: ["approved", "processing", "shipped", "delivered", "rejected", "cancelled"],
  processing: ["processing", "shipped", "delivered", "rejected", "cancelled"],
  shipped: ["shipped", "delivered", "cancelled"],
  delivered: ["delivered"],
  rejected: ["rejected"],
  cancelled: ["cancelled"],
};

const isTerminalItem = (s: OrderItemStatus) =>
  s === "delivered" || s === "rejected" || s === "cancelled";

export function OrdersTable({ orders, mode, onItemStatus, onOrderStatus }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const { t, tx } = useI18n();
  const list = orders.filter(
    (o) =>
      (o.id + o.customer.name).toLowerCase().includes(q.toLowerCase()) &&
      (!status || o.status === status),
  );

  const run = async (key: string, fn: () => Promise<Result>, success: string) => {
    setBusy(key);
    const r = await fn();
    setBusy(null);
    if (r.ok) toast.success(success);
    else toast.error(tx(r.error));
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap gap-3">
        <Input
          aria-label={t("shop.searchOrders")}
          placeholder={t("shop.searchOrdersPlaceholder")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="max-w-xs"
        />
        <select
          aria-label={t("shop.filterByStatus")}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="h-9 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">{t("shop.allStatuses")}</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {orderStatusLabel(t, s)}
            </option>
          ))}
        </select>
      </div>
      {list.length === 0 ? (
        <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          {t("shop.noOrdersTable")}
        </p>
      ) : (
        <div className="divide-y rounded-2xl border bg-card">
          {list.map((o) => {
            const pendingItems = o.items.filter((i) => i.status === "pending");
            const allowedOrderStatuses = VALID_ORDER_TRANSITIONS[o.status] ?? [o.status];
            return (
              <div key={o.id}>
                <div className="flex flex-wrap items-center gap-3 p-4 text-sm">
                  <button
                    className="flex min-w-0 basis-48 flex-1 items-center gap-2 text-left"
                    onClick={() => setOpen(open === o.id ? null : o.id)}
                    aria-expanded={open === o.id}
                  >
                    {open === o.id ? (
                      <ChevronUp className="h-4 w-4 shrink-0" />
                    ) : (
                      <ChevronDown className="h-4 w-4 shrink-0" />
                    )}
                    <span className="min-w-0">
                      <span className="font-semibold">{o.id}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {t("shop.customerDateItems", {
                          customer: o.customer.name,
                          date: formatDate(o.createdAt),
                          count: o.items.length,
                        })}
                      </span>
                    </span>
                  </button>
                  <StatusPill status={o.status} label={orderStatusLabel(t, o.status)} />
                  {mode === "admin" && onOrderStatus ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {o.status === "pending" && (
                        <>
                          <Button
                            size="sm"
                            disabled={busy === o.id}
                            onClick={() =>
                              run(
                                o.id,
                                () => onOrderStatus(o.id, "processing"),
                                t("shop.orderApproved"),
                              )
                            }
                          >
                            <Check className="h-4 w-4" />
                            {t("shop.approve")}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy === o.id}
                            onClick={() =>
                              run(
                                o.id,
                                () => onOrderStatus(o.id, "cancelled"),
                                t("shop.orderRejected"),
                              )
                            }
                          >
                            <X className="h-4 w-4" />
                            {t("shop.reject")}
                          </Button>
                        </>
                      )}
                      <select
                        aria-label={t("shop.updateStatusOf", { id: o.id })}
                        value={o.status}
                        disabled={busy === o.id || allowedOrderStatuses.length <= 1}
                        onChange={(e) =>
                          run(
                            o.id,
                            () => onOrderStatus(o.id, e.target.value as OrderStatus),
                            t("shop.orderMarked", { status: orderStatusLabel(t, e.target.value) }),
                          )
                        }
                        className="h-8 rounded-md border border-input bg-background px-2 text-xs disabled:opacity-60"
                      >
                        {allowedOrderStatuses.map((s) => (
                          <option key={s} value={s}>
                            {orderStatusLabel(t, s)}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    pendingItems.length > 0 && (
                      <span className="text-xs font-semibold text-primary">
                        {t("shop.awaitingYourApproval", { count: pendingItems.length })}
                      </span>
                    )
                  )}
                  {busy === o.id && (
                    <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                  )}
                  <span className="tabular-nums w-28 text-right font-semibold">
                    {formatPrice(o.merchantTotal ?? o.total)}
                  </span>
                </div>
                {open === o.id && (
                  <div className="grid gap-4 bg-secondary/60 p-4 text-sm lg:grid-cols-[1fr_260px]">
                    <ul className="divide-y rounded-xl border bg-card">
                      {o.items.map((i) => {
                        const allowedItemStatuses = VALID_ITEM_TRANSITIONS[i.status] ?? [i.status];
                        const canEdit = !isTerminalItem(i.status) && allowedItemStatuses.length > 1;
                        return (
                          <li key={i.id} className="flex flex-wrap items-center gap-3 p-3">
                            <ProductImage src={i.image} alt="" className="h-11 w-11 rounded-lg" />
                            <span className="min-w-40 flex-1">
                              {i.name}
                              <span className="tabular-nums block text-xs text-muted-foreground">
                                {i.merchantName} · {i.quantity} × {formatPrice(i.price)}
                              </span>
                            </span>
                            <StatusPill status={i.status} />
                            {canEdit && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {i.status === "pending" && (
                                  <>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      disabled={busy === i.id}
                                      aria-label={t("shop.approveNamed", { name: i.name })}
                                      onClick={() =>
                                        run(
                                          i.id,
                                          () => onItemStatus(i.id, "approved"),
                                          t("shop.itemApproved"),
                                        )
                                      }
                                    >
                                      <Check className="h-3.5 w-3.5 text-primary" />
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      disabled={busy === i.id}
                                      aria-label={t("shop.rejectNamed", { name: i.name })}
                                      onClick={() =>
                                        run(
                                          i.id,
                                          () => onItemStatus(i.id, "rejected"),
                                          t("shop.itemRejected"),
                                        )
                                      }
                                    >
                                      <X className="h-3.5 w-3.5 text-destructive" />
                                    </Button>
                                  </>
                                )}
                                <select
                                  aria-label={t("shop.updateStatusOf", { id: i.name })}
                                  value={i.status}
                                  disabled={busy === i.id}
                                  onChange={(e) => {
                                    const nextStatus = e.target.value as OrderItemStatus;
                                    void run(
                                      i.id,
                                      () => onItemStatus(i.id, nextStatus),
                                      nextStatus === "rejected" || nextStatus === "cancelled"
                                        ? t("shop.itemRejected")
                                        : t("shop.orderMarked", {
                                            status: statusLabel(t, nextStatus),
                                          }),
                                    );
                                  }}
                                  className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                                >
                                  {allowedItemStatuses.map((s) => (
                                    <option key={s} value={s}>
                                      {statusLabel(t, s)}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    <div className="space-y-1">
                      <p className="font-semibold">{t("shop.customer")}</p>
                      <p>{o.customer.name}</p>
                      <p>
                        {o.customer.email} · {o.customer.phone}
                      </p>
                      <p className="text-muted-foreground">
                        {o.customer.address}, {o.customer.city}
                      </p>
                      {o.customer.notes && <p className="mt-1 italic">"{o.customer.notes}"</p>}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
