import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ClipboardList, DollarSign, Package, Store, Users } from "lucide-react";
import { useStore } from "@/context/StoreContext";
import { countCustomers } from "@/services/accountService";
import { PageTitle, StatCard } from "@/components/dashboard/DashboardShell";
import { formatPrice } from "@/utils/format";

export const Route = createFileRoute("/_authenticated/admin/")({ component: AdminOverview });

function AdminOverview() {
  const { allProducts, allCategories, merchants, stores, orders } = useStore();
  const [customers, setCustomers] = useState(0);
  useEffect(() => {
    void countCustomers().then(setCustomers);
  }, []);
  const revenue = orders.filter((o) => o.status !== "cancelled").reduce((s, o) => s + o.total, 0);
  const pendingProducts = allProducts.filter((p) => p.approvalStatus === "pending").length;

  return (
    <>
      <PageTitle title="Marketplace overview" sub="Everything on Yosti Store, at a glance." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          label="Products"
          value={allProducts.length}
          icon={Package}
          hint={pendingProducts > 0 ? `${pendingProducts} awaiting approval` : undefined}
        />
        <StatCard
          label="Merchants"
          value={merchants.length}
          icon={Store}
          hint={`${stores.filter((s) => s.status === "active").length} active stores`}
        />
        <StatCard label="Customers" value={customers} icon={Users} />
        <StatCard label="Orders" value={orders.length} icon={ClipboardList} />
        <StatCard label="GMV" value={formatPrice(revenue)} icon={DollarSign} />
      </div>
      <div className="mt-6 rounded-2xl border bg-card p-5">
        <h2 className="mb-4 font-semibold">Products per category</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {allCategories.map((c) => {
            const n = allProducts.filter((p) => p.category === c.id).length;
            return (
              <div key={c.id} className="text-sm">
                <div className="flex justify-between">
                  <span>{c.name}</span>
                  <span className="font-semibold">{n}</span>
                </div>
                <div className="mt-1 h-2 rounded-full bg-muted">
                  <div
                    className="h-2 rounded-full bg-primary"
                    style={{ width: `${Math.min(100, n * 5)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
