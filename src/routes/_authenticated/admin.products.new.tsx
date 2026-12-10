import { createFileRoute } from "@tanstack/react-router";
import { PageTitle } from "@/components/dashboard/DashboardShell";
import { AdminProductEditor } from "@/components/forms/AdminProductEditor";

export const Route = createFileRoute("/_authenticated/admin/products/new")({
  component: () => (
    <>
      <PageTitle title="Add product" sub="Add a product to any store." />
      <AdminProductEditor />
    </>
  ),
});
