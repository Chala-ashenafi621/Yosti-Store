import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Upload } from "lucide-react";
import { toast } from "sonner";
import { useMerchantData } from "@/hooks/useMerchantData";
import { useStore } from "@/context/StoreContext";
import { saveImage } from "@/services/imageService";
import type { Store } from "@/types/store";
import { PageTitle } from "@/components/dashboard/DashboardShell";
import { ProductImage } from "@/components/products/ProductImage";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/I18nProvider";

export const Route = createFileRoute("/_authenticated/merchant/store")({
  component: StoreSettings,
});

function StoreSettings() {
  const { store } = useMerchantData();
  const { updateStore } = useStore();
  const { t, tx } = useI18n();
  const [f, setF] = useState<Store | undefined>(store);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => setF(store), [store]);
  if (!f) return <p className="text-muted-foreground">{t("errors.noStore")}</p>;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const er: Record<string, string> = {};
    if (f.name.trim().length < 3) er.name = "Store name must be at least 3 characters.";
    if (f.description.trim().length < 10)
      er.description = "Add a short description (10+ characters).";
    if (!/^\S+@\S+\.\S+$/.test(f.email)) er.email = "Enter a valid email.";
    if (!/^\+?[0-9\s-]{9,16}$/.test(f.phone)) er.phone = "Enter a valid phone number.";
    setErrors(er);
    if (Object.keys(er).length) return;
    const r = await updateStore({ ...f, name: f.name.trim() });
    if (r.ok) toast.success(t("dashboard.storeSaved"));
    else toast.error(tx(r.error));
  };

  const upload = async (file?: File) => {
    if (!file) return;
    try {
      setF({ ...f, logo: await saveImage(file) });
    } catch (err) {
      toast.error(tx(err instanceof Error ? err.message : "Upload failed"));
    }
  };

  const field = (k: keyof Store, label: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={k}>{label}</Label>
      <Input
        id={k}
        value={String(f[k])}
        onChange={(e) => setF({ ...f, [k]: e.target.value })}
        aria-invalid={!!errors[k]}
      />
      {errors[k] && <p className="text-xs text-destructive">{tx(errors[k])}</p>}
    </div>
  );

  return (
    <>
      <PageTitle title={t("dashboard.storeSettings")} />
      <form
        onSubmit={submit}
        noValidate
        className="max-w-2xl space-y-4 rounded-2xl border bg-card p-6 shadow-card"
      >
        <div className="flex items-center gap-4">
          <ProductImage
            src={f.logo}
            alt={t("dashboard.storeLogo")}
            className="h-20 w-20 rounded-full"
          />
          <label className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-muted">
            <Upload className="h-4 w-4" /> {t("dashboard.changeLogo")}
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(e) => upload(e.target.files?.[0])}
            />
          </label>
        </div>
        {field("name", t("dashboard.storeName"))}
        <div className="space-y-1.5">
          <Label htmlFor="description">{t("dashboard.description")}</Label>
          <Textarea
            id="description"
            value={f.description}
            onChange={(e) => setF({ ...f, description: e.target.value })}
            aria-invalid={!!errors.description}
          />
          {errors.description && (
            <p className="text-xs text-destructive">{tx(errors.description)}</p>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {field("email", t("dashboard.contactEmail"))}
          {field("phone", t("dashboard.phone"))}
          {field("city", t("dashboard.city"))}
        </div>
        <Button type="submit">{t("common.saveChanges")}</Button>
      </form>
    </>
  );
}
