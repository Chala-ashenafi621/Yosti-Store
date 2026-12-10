import { createFileRoute, Link } from "@tanstack/react-router";
import { PackageX } from "lucide-react";
import { useStore } from "@/context/StoreContext";
import { PageTitle } from "@/components/dashboard/DashboardShell";
import { AdminProductEditor } from "@/components/forms/AdminProductEditor";
import { EmptyState } from "@/components/common/EmptyState";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/admin/products/$id/edit")({
  component: EditProduct,
});

function EditProduct() {
  const { id } = Route.useParams();
  const { allProducts, ready } = useStore();
  const product = allProducts.find((p) => p.id === id);
  if (!product) {
    if (!ready) return <p className="text-muted-foreground">Loading…</p>;
    return (
      <EmptyState
        icon={PackageX}
        title="Product not found"
        text="This product doesn't exist."
        action={
          <Button asChild>
            <Link to="/admin/products">Back to products</Link>
          </Button>
        }
      />
    );
  }
  return (
    <>
      <PageTitle title="Edit product" sub={`${product.name} · ${product.merchantName}`} />
      <AdminProductEditor key={product.id} product={product} />
    </>
  );
}
