import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertTriangle, ClipboardList, DollarSign, Package } from "lucide-react";
import { useMerchantData } from "@/hooks/useMerchantData";
import { PageTitle, StatCard, StatusPill } from "@/components/dashboard/DashboardShell";
import { Button } from "@/components/ui/button";
import { formatDate, formatPrice } from "@/utils/format";
import { useI18n } from "@/i18n/I18nProvider";

export const Route = createFileRoute("/_authenticated/merchant/")({ component: Overview });

function Overview() {
  const d = useMerchantData();
  const { t } = useI18n();
  const delivered = d.orders.filter((o) => o.status === "delivered").length;
  const unitsSold = d.products.reduce((s, p) => s + (p.unitsSold ?? 0), 0);
  const unitsDelivered = d.products.reduce((s, p) => s + (p.unitsDelivered ?? 0), 0);
  const pendingProducts = d.products.filter((p) => p.approvalStatus === "pending").length;
  return (
    <>
      <PageTitle
        title={t("dashboard.welcomeStore", {
          store: d.store?.name ?? t("dashboard.merchantFallback"),
        })}
        sub={t("dashboard.storeDoing")}
        action={
          <Button asChild>
            <Link to="/merchant/products/new">{t("dashboard.addProduct")}</Link>
          </Button>
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={t("dashboard.totalProducts")}
          value={d.products.length}
          icon={Package}
          hint={
            pendingProducts > 0 ? `${pendingProducts} ${t("common.status_pending")}` : undefined
          }
        />
        <StatCard
          label={t("dashboard.totalOrders")}
          value={d.orders.length}
          icon={ClipboardList}
          hint={t("dashboard.deliveredCount", { count: delivered })}
        />
        <StatCard
          label={t("dashboard.totalSales")}
          value={formatPrice(d.sales)}
          icon={DollarSign}
          hint={t("shop.soldDeliveredLine", { sold: unitsSold, delivered: unitsDelivered })}
        />
        <StatCard
          label={t("dashboard.lowStock")}
          value={d.lowStock.length}
          icon={AlertTriangle}
          hint={t("dashboard.fiveOrFewer")}
        />
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <div className="rounded-2xl border bg-card p-5">
          <h2 className="mb-4 font-semibold">{t("dashboard.recentOrders")}</h2>
          {d.orders.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("dashboard.noOrdersMerchant")}</p>
          ) : (
            <ul className="divide-y text-sm">
              {d.orders.slice(0, 5).map((o) => (
                <li key={o.id} className="flex items-center justify-between py-2">
                  <span>
                    <span className="font-medium">{o.id}</span>
                    <span className="block text-xs text-muted-foreground">
                      {o.customer.name} · {formatDate(o.createdAt)}
                    </span>
                  </span>
                  <span className="flex items-center gap-3">
                    <StatusPill status={o.status} />
                    {formatPrice(o.merchantTotal)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="rounded-2xl border bg-card p-5">
          <h2 className="mb-4 font-semibold">{t("dashboard.lowStockProducts")}</h2>
          {d.lowStock.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("dashboard.wellStocked")}</p>
          ) : (
            <ul className="divide-y text-sm">
              {d.lowStock.slice(0, 6).map((p) => (
                <li key={p.id} className="flex items-center justify-between py-2">
                  <span>{p.name}</span>
                  <Link
                    to="/merchant/products/$id/edit"
                    params={{ id: p.id }}
                    className="font-semibold text-destructive hover:underline"
                  >
                    {t("dashboard.leftCount", { count: p.stock })}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}
