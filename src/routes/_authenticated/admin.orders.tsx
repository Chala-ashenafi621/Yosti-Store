import { createFileRoute } from "@tanstack/react-router";
import { useStore } from "@/context/StoreContext";
import { PageTitle } from "@/components/dashboard/DashboardShell";
import { OrdersTable } from "@/components/dashboard/OrdersTable";

export const Route = createFileRoute("/_authenticated/admin/orders")({ component: AdminOrders });

function AdminOrders() {
  const { orders, setItemStatus, setOrderStatus } = useStore();
  const pending = orders.filter((o) => o.status === "pending").length;
  return (
    <>
      <PageTitle
        title="All orders"
        sub={`${orders.length} orders · ${pending} awaiting approval`}
      />
      <OrdersTable
        mode="admin"
        orders={orders}
        onItemStatus={setItemStatus}
        onOrderStatus={setOrderStatus}
      />
    </>
  );
}
