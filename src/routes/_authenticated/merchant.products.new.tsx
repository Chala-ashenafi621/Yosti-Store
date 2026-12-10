import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { useMerchantData } from "@/hooks/useMerchantData";
import { useStore } from "@/context/StoreContext";
import { formFromProduct, productFromForm, validateProductForm } from "@/services/productService";
import { ProductForm } from "@/components/forms/ProductForm";
import { PageTitle } from "@/components/dashboard/DashboardShell";
import { useI18n } from "@/i18n/I18nProvider";

export const Route = createFileRoute("/_authenticated/merchant/products/new")({
  component: NewProduct,
});

function NewProduct() {
  const d = useMerchantData();
  const { allProducts, categories, upsertProduct } = useStore();
  const navigate = useNavigate();
  const { t, tx } = useI18n();
  return (
    <>
      <PageTitle title={t("dashboard.addProduct")} sub={t("dashboard.addProductPendingSub")} />
      <ProductForm
        initial={formFromProduct()}
        allowedCategories={d.merchant?.categories ?? []}
        submitLabel={t("dashboard.createProduct")}
        approvalNotice={
          <div className="rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">
              {t("dashboard.approvalRequiredTitle")}:{" "}
            </span>
            {t("dashboard.addProductPendingSub")}
          </div>
        }
        validate={(f) =>
          validateProductForm(
            f,
            allProducts,
            undefined,
            categories.map((c) => c.id),
          )
        }
        onSubmit={async (f) => {
          const r = await upsertProduct(
            productFromForm(f, { merchantId: d.merchantId, merchantName: d.store?.name ?? "" }),
            true,
          );
          if (!r.ok) {
            toast.error(tx(r.error));
            return false;
          }
          toast.success(t("dashboard.productSubmittedPending"));
          navigate({ to: "/merchant/products" });
          return true;
        }}
      />
    </>
  );
}
