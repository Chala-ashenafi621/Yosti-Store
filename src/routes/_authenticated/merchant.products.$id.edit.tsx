import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { PackageX } from "lucide-react";
import { toast } from "sonner";
import { useMerchantData } from "@/hooks/useMerchantData";
import { useStore } from "@/context/StoreContext";
import { formFromProduct, productFromForm, validateProductForm } from "@/services/productService";
import { ProductForm } from "@/components/forms/ProductForm";
import { PageTitle, StatusPill } from "@/components/dashboard/DashboardShell";
import { EmptyState } from "@/components/common/EmptyState";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/I18nProvider";

export const Route = createFileRoute("/_authenticated/merchant/products/$id/edit")({
  component: EditProduct,
});

function EditProduct() {
  const { id } = Route.useParams();
  const d = useMerchantData();
  const { allProducts, categories, upsertProduct } = useStore();
  const navigate = useNavigate();
  const { t, tx } = useI18n();
  // Only the owner's products are found here — other merchants' products are not editable.
  const product = d.products.find((p) => p.id === id);

  if (!product)
    return (
      <EmptyState
        icon={PackageX}
        title={t("dashboard.productNotFound")}
        text={t("dashboard.productNotFoundOther")}
        action={
          <Button asChild>
            <Link to="/merchant/products">{t("dashboard.backToProducts")}</Link>
          </Button>
        }
      />
    );

  return (
    <>
      <PageTitle title={t("dashboard.editProduct")} sub={product.name} />
      <ProductForm
        initial={formFromProduct(product)}
        allowedCategories={d.merchant?.categories ?? []}
        submitLabel={
          product.approvalStatus === "rejected"
            ? t("dashboard.saveAndResubmit")
            : t("common.saveChanges")
        }
        approvalNotice={
          product.approvalStatus !== "approved" ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-secondary/60 px-4 py-3 text-xs">
              <div className="space-y-1">
                <p className="font-semibold text-foreground">
                  {product.approvalStatus === "rejected"
                    ? t("dashboard.rejectedProductResubmit")
                    : t("dashboard.pendingProductNotice")}
                </p>
                {product.approvalNote && (
                  <p className="text-muted-foreground">
                    {t("dashboard.adminNoteLabel")}: {product.approvalNote}
                  </p>
                )}
              </div>
              <StatusPill status={product.approvalStatus} />
            </div>
          ) : undefined
        }
        validate={(f) =>
          validateProductForm(
            f,
            allProducts,
            product.id,
            categories.map((c) => c.id),
          )
        }
        onSubmit={async (f) => {
          const r = await upsertProduct(
            productFromForm(
              f,
              { merchantId: d.merchantId, merchantName: product.merchantName },
              product,
            ),
            false,
          );
          if (!r.ok) {
            toast.error(tx(r.error));
            return false;
          }
          toast.success(
            product.approvalStatus === "rejected"
              ? t("dashboard.productResubmitted")
              : t("dashboard.changesSaved"),
          );
          navigate({ to: "/merchant/products" });
          return true;
        }}
      />
    </>
  );
}
