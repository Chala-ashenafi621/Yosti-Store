import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { MessageSquareWarning, Package } from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/context/StoreContext";
import { useAuth } from "@/context/AuthContext";
import { openConversation } from "@/services/messagingService";
import { EmptyState } from "@/components/common/EmptyState";
import { StatusPill } from "@/components/dashboard/DashboardShell";
import { Button } from "@/components/ui/button";
import { formatDate, formatPrice } from "@/utils/format";
import { useI18n } from "@/i18n/I18nProvider";
import { orderStatusLabel } from "@/i18n/helpers";

export const Route = createFileRoute("/_authenticated/orders/")({
  head: () => ({
    meta: [
      { title: "Order history — Yosti Store" },
      { name: "description", content: "View your previous Yosti Store orders." },
      { property: "og:title", content: "Order history — Yosti Store" },
      { property: "og:description", content: "View your previous orders." },
    ],
  }),
  component: Orders,
});

function Orders() {
  const { orders } = useStore();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { t, tx } = useI18n();
  const [busyId, setBusyId] = useState<string | null>(null);
  const mine = orders.filter((o) => o.userId === user?.id);

  const handleComplain = async (orderId: string) => {
    setBusyId(orderId);
    const res = await openConversation({ type: "customer_complaint", orderId });
    setBusyId(null);
    if (!res.ok) {
      toast.error(tx(res.error));
      return;
    }
    await navigate({ to: "/messages", search: { conversation: res.data.id } as never });
  };

  return (
    <div className="container-page py-8">
      <h1 className="mb-6 text-3xl font-bold">{t("shop.orderHistory")}</h1>
      {mine.length === 0 ? (
        <EmptyState
          icon={Package}
          title={t("shop.noOrdersTitle")}
          text={t("shop.noOrdersText")}
          action={
            <Button asChild>
              <Link to="/shop">{t("shop.startShopping")}</Link>
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {mine.map((o) => (
            <div
              key={o.id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-card p-5 transition hover:shadow-lift"
            >
              <Link to="/orders/$id" params={{ id: o.id }} className="min-w-0 flex-1">
                <p className="font-semibold hover:text-primary">{o.id}</p>
                <p className="text-sm text-muted-foreground">
                  {t("shop.dateItems", {
                    date: formatDate(o.createdAt),
                    count: o.items.reduce((s, i) => s + i.quantity, 0),
                  })}
                </p>
              </Link>
              <div className="flex flex-wrap items-center gap-3">
                <StatusPill status={o.status} label={orderStatusLabel(t, o.status)} />
                <span className="tabular-nums font-bold">{formatPrice(o.total)}</span>
                <Button
                  size="sm"
                  variant="outline"
                  className="rounded-full"
                  disabled={busyId === o.id}
                  onClick={() => void handleComplain(o.id)}
                >
                  <MessageSquareWarning className="mr-1.5 h-3.5 w-3.5" />
                  {t("messaging.complainButton")}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
