import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { useStore } from "@/context/StoreContext";
import type { Product } from "@/types/product";
import { formFromProduct, productFromForm, validateProductForm } from "@/services/productService";
import { ProductForm } from "./ProductForm";
import { Label } from "@/components/ui/label";

/** Admin add/edit: the admin may manage products of any store. */
export function AdminProductEditor({ product }: { product?: Product }) {
  const { allProducts, categories, stores, upsertProduct } = useStore();
  const navigate = useNavigate();
  const [merchantId, setMerchantId] = useState(
    product?.merchantId ?? (stores.find((s) => s.isMain) ?? stores[0])?.merchantId ?? "",
  );
  const store = stores.find((s) => s.merchantId === merchantId);

  return (
    <>
      {!product && (
        <div className="mb-4 max-w-sm space-y-1.5">
          <Label htmlFor="store">Store</Label>
          <select
            id="store"
            value={merchantId}
            onChange={(e) => setMerchantId(e.target.value)}
            className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            {stores.map((s) => (
              <option key={s.merchantId} value={s.merchantId}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      )}
      <ProductForm
        initial={formFromProduct(product)}
        allowedCategories={categories.map((c) => c.id)}
        submitLabel={product ? "Save changes" : "Create product"}
        validate={(f) =>
          validateProductForm(
            f,
            allProducts,
            product?.id,
            categories.map((c) => c.id),
          )
        }
        onSubmit={async (f) => {
          if (!merchantId) {
            toast.error("Choose a store first.");
            return false;
          }
          const r = await upsertProduct(
            productFromForm(f, { merchantId, merchantName: store?.name ?? "" }, product),
            !product,
          );
          if (!r.ok) {
            toast.error(r.error);
            return false;
          }
          toast.success(product ? "Changes saved" : "Product created");
          await navigate({ to: "/admin/products" });
          return true;
        }}
      />
    </>
  );
}
