import { createFileRoute } from "@tanstack/react-router";
import { useMerchantData } from "@/hooks/useMerchantData";
import { useStore } from "@/context/StoreContext";
import { PageTitle } from "@/components/dashboard/DashboardShell";
import { OrdersTable } from "@/components/dashboard/OrdersTable";
import { useI18n } from "@/i18n/I18nProvider";

export const Route = createFileRoute("/_authenticated/merchant/orders")({
  component: MerchantOrders,
});

function MerchantOrders() {
  const d = useMerchantData();
  const { setItemStatus } = useStore();
  const { t } = useI18n();
  return (
    <>
      <PageTitle title={t("dashboard.orders")} sub={t("dashboard.ordersSubMerchant")} />
      <OrdersTable mode="merchant" orders={d.orders} onItemStatus={setItemStatus} />
    </>
  );
}
