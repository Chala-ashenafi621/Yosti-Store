import { createFileRoute } from "@tanstack/react-router";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ClipboardList, DollarSign, Package, TrendingUp } from "lucide-react";
import { useMerchantData } from "@/hooks/useMerchantData";
import { useI18n } from "@/i18n/I18nProvider";
import { categoryName, orderStatusLabel } from "@/i18n/helpers";
import { ORDER_STATUSES } from "@/types/order";
import { PageTitle, StatCard } from "@/components/dashboard/DashboardShell";
import { formatPrice } from "@/utils/format";

export const Route = createFileRoute("/_authenticated/merchant/analytics")({
  component: Analytics,
});

function Analytics() {
  const d = useMerchantData();
  const { t } = useI18n();
  const byCat = Object.entries(
    d.products.reduce<Record<string, number>>(
      (acc, p) => ({ ...acc, [p.category]: (acc[p.category] ?? 0) + 1 }),
      {},
    ),
  ).map(([k, v]) => ({ name: categoryName(t, k), products: v }));
  const byStatus = ORDER_STATUSES.map((s) => ({
    name: orderStatusLabel(t, s),
    orders: d.orders.filter((o) => o.status === s).length,
  }));
  const avg = d.orders.length ? d.sales / d.orders.length : 0;
  const unitsSold = d.products.reduce((s, p) => s + (p.unitsSold ?? 0), 0);
  const unitsDelivered = d.products.reduce((s, p) => s + (p.unitsDelivered ?? 0), 0);

  return (
    <>
      <PageTitle title={t("account.nav_analytics")} sub={t("dashboard.analyticsSub")} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={t("dashboard.products")}
          value={d.products.length}
          icon={Package}
          hint={t("dashboard.activeCount", {
            count: d.products.filter((p) => p.status === "active").length,
          })}
        />
        <StatCard label={t("dashboard.orders")} value={d.orders.length} icon={ClipboardList} />
        <StatCard
          label={t("dashboard.sales")}
          value={formatPrice(d.sales)}
          icon={DollarSign}
          hint={t("shop.soldDeliveredLine", { sold: unitsSold, delivered: unitsDelivered })}
        />
        <StatCard label={t("dashboard.avgOrder")} value={formatPrice(avg)} icon={TrendingUp} />
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        {[
          {
            title: t("dashboard.productsByCategory"),
            data: byCat,
            key: "products",
            label: t("dashboard.products"),
            fill: "var(--chart-1)",
          },
          {
            title: t("dashboard.ordersByStatus"),
            data: byStatus,
            key: "orders",
            label: t("dashboard.orders"),
            fill: "var(--chart-2)",
          },
        ].map((c) => (
          <div key={c.title} className="rounded-2xl border bg-card p-5">
            <h2 className="mb-4 font-semibold">{c.title}</h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={c.data}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="name" fontSize={12} />
                  <YAxis allowDecimals={false} fontSize={12} />
                  <Tooltip />
                  <Bar dataKey={c.key} name={c.label} fill={c.fill} radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
