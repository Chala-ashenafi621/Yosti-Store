import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { CheckCircle2, Clock, MessageSquareWarning, PackageX, XCircle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useStore } from "@/context/StoreContext";
import { useAuth } from "@/context/AuthContext";
import { openConversation } from "@/services/messagingService";
import type { OrderStatus } from "@/types/order";
import { useI18n } from "@/i18n/I18nProvider";
import { orderStatusLabel, statusLabel } from "@/i18n/helpers";
import type { TKey } from "@/i18n/types";
import { EmptyState } from "@/components/common/EmptyState";
import { StatusPill } from "@/components/dashboard/DashboardShell";
import { ProductImage } from "@/components/products/ProductImage";
import { Button } from "@/components/ui/button";
import { formatDate, formatPrice } from "@/utils/format";
import { OrderSummary } from "./cart";

export const Route = createFileRoute("/_authenticated/orders/$id")({
  head: () => ({
    meta: [
      { title: "Order details — Yosti Store" },
      { name: "description", content: "Track your Yosti Store order and its approval status." },
      { property: "og:title", content: "Order details — Yosti Store" },
      { property: "og:description", content: "Track your order status." },
    ],
  }),
  component: OrderPage,
});

type Event = { id: string; status: string; created_at: string; order_item_id: string | null };

const headline: Record<OrderStatus, { icon: typeof Clock; title: TKey; text: TKey; tone: string }> =
  {
    pending: {
      icon: Clock,
      title: "shop.headPendingTitle",
      text: "shop.headPendingText",
      tone: "text-highlight",
    },
    processing: {
      icon: CheckCircle2,
      title: "shop.headProcessingTitle",
      text: "shop.headProcessingText",
      tone: "text-success",
    },
    shipped: {
      icon: CheckCircle2,
      title: "shop.headShippedTitle",
      text: "shop.headShippedText",
      tone: "text-success",
    },
    delivered: {
      icon: CheckCircle2,
      title: "shop.headDeliveredTitle",
      text: "shop.headDeliveredText",
      tone: "text-success",
    },
    cancelled: {
      icon: XCircle,
      title: "shop.headCancelledTitle",
      text: "shop.headCancelledText",
      tone: "text-destructive",
    },
  };

function OrderPage() {
  const { id } = Route.useParams();
  const { orders, ready } = useStore();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { t, tx, lang } = useI18n();
  const [events, setEvents] = useState<Event[]>([]);
  const [complaintBusy, setComplaintBusy] = useState(false);
  const o = orders.find((x) => x.id === id);

  useEffect(() => {
    let alive = true;
    void supabase
      .from("order_events")
      .select("id,status,created_at,order_item_id")
      .eq("order_id", id)
      .order("created_at")
      .then(({ data }) => {
        if (alive) setEvents(data ?? []);
      });
    return () => {
      alive = false;
    };
  }, [id, o?.status, o?.updatedAt]);

  if (!o) {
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
          title={t("shop.orderNotFound")}
          text={t("shop.orderNotFoundText")}
          action={
            <Button asChild>
              <Link to="/orders">{t("common.myOrders")}</Link>
            </Button>
          }
        />
      </div>
    );
  }
  const h = headline[o.status];
  const itemName = (itemId: string | null) => o.items.find((i) => i.id === itemId)?.name;

  const handleComplain = async () => {
    setComplaintBusy(true);
    const res = await openConversation({ type: "customer_complaint", orderId: o.id });
    setComplaintBusy(false);
    if (!res.ok) {
      toast.error(tx(res.error));
      return;
    }
    await navigate({ to: "/messages", search: { conversation: res.data.id } as never });
  };

  return (
    <div className="container-page max-w-3xl py-10">
      <div className="text-center">
        <h.icon className={`mx-auto h-14 w-14 ${h.tone}`} />
        <h1 className="mt-4 text-3xl font-bold">{t(h.title)}</h1>
        <p className="mt-2 text-muted-foreground">{t(h.text)}</p>
        <p className="mt-2 text-sm text-muted-foreground">
          {t("shop.orderLabel")} <span className="font-semibold text-foreground">{o.id}</span> ·{" "}
          {formatDate(o.createdAt)}
        </p>
        <div className="mt-2">
          <StatusPill status={o.status} label={orderStatusLabel(t, o.status)} />
        </div>
      </div>
      <div className="mt-8 rounded-2xl border bg-card p-6 shadow-card">
        <ul className="mb-6 divide-y">
          {o.items.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <ProductImage src={i.image} alt="" className="h-14 w-14 rounded-lg" />
              <span className="min-w-40 flex-1">
                {i.name}
                <span className="block text-xs text-muted-foreground">
                  {i.merchantName} · {i.quantity} × {formatPrice(i.price)}
                </span>
              </span>
              <StatusPill status={i.status} />
              <span className="tabular-nums font-semibold">
                {formatPrice(i.price * i.quantity)}
              </span>
            </li>
          ))}
        </ul>
        <OrderSummary
          subtotal={o.subtotal}
          shipping={o.shipping}
          total={o.total}
          count={o.items.reduce((s, i) => s + i.quantity, 0)}
        />
        <div className="mt-6 rounded-lg bg-secondary p-4 text-sm">
          <p className="font-semibold">{t("shop.deliveringTo")}</p>
          <p>
            {o.customer.name} · {o.customer.phone}
          </p>
          <p className="text-muted-foreground">
            {o.customer.address}, {o.customer.city}
          </p>
        </div>
      </div>
      {events.length > 0 && (
        <div className="mt-6 rounded-2xl border bg-card p-6">
          <h2 className="mb-4 font-semibold">{t("shop.orderHistory")}</h2>
          <ol className="space-y-3 border-l pl-5 text-sm">
            {events.map((e) => (
              <li key={e.id} className="relative">
                <span className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full bg-primary" />
                <span className="font-medium">
                  {e.order_item_id
                    ? `${itemName(e.order_item_id) ?? t("shop.item")} · ${statusLabel(t, e.status)}`
                    : orderStatusLabel(t, e.status)}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {new Date(e.created_at).toLocaleString(lang === "en" ? "en-GB" : `${lang}-ET`)}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {user && o.userId === user.id && (
          <Button variant="outline" disabled={complaintBusy} onClick={() => void handleComplain()}>
            <MessageSquareWarning className="mr-1.5 h-4 w-4" />
            {t("messaging.complainButton")}
          </Button>
        )}
        <Button asChild>
          <Link to="/shop">{t("shop.continueShopping")}</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/orders">{t("shop.allOrders")}</Link>
        </Button>
      </div>
    </div>
  );
}
