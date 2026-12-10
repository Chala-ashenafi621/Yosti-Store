import { useEffect, useState, type FormEvent } from "react";
import { Upload } from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/context/StoreContext";
import { saveImage } from "@/services/imageService";
import type { Store } from "@/types/store";
import { ProductImage } from "@/components/products/ProductImage";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

/** Admin editor for the marketplace's main store profile (Yosti Store). */
export function MainStoreEditor() {
  const { mainStore, updateStore, allProducts } = useStore();
  const [f, setF] = useState<Store | undefined>(mainStore);
  const [saving, setSaving] = useState(false);
  useEffect(() => setF(mainStore), [mainStore]);
  if (!f) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (f.name.trim().length < 3) return toast.error("Store name must be at least 3 characters.");
    if (f.description.trim().length < 10)
      return toast.error("Add a short description (10+ characters).");
    setSaving(true);
    const r = await updateStore({ ...f, name: f.name.trim() });
    setSaving(false);
    if (r.ok) toast.success("Main store profile saved");
    else toast.error(r.error);
  };
  const upload = async (file?: File) => {
    if (!file) return;
    try {
      setF({ ...f, logo: await saveImage(file) });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    }
  };

  return (
    <details className="mb-8 rounded-2xl border bg-card p-4">
      <summary className="flex cursor-pointer items-center gap-3">
        <ProductImage src={f.logo} alt="" className="h-10 w-10 rounded-full" />
        <span className="font-semibold">Main store: {mainStore?.name}</span>
        <span className="text-xs text-muted-foreground">
          {allProducts.length} products shown · edit profile
        </span>
      </summary>
      <form onSubmit={submit} noValidate className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="flex items-center gap-3 sm:col-span-2">
          <ProductImage src={f.logo} alt="Main store logo" className="h-16 w-16 rounded-full" />
          <label className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-muted">
            <Upload className="h-4 w-4" /> Change logo
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => upload(e.target.files?.[0])}
            />
          </label>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ms-name">Store name</Label>
          <Input
            id="ms-name"
            value={f.name}
            onChange={(e) => setF({ ...f, name: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ms-city">City</Label>
          <Input
            id="ms-city"
            value={f.city}
            onChange={(e) => setF({ ...f, city: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ms-email">Email</Label>
          <Input
            id="ms-email"
            value={f.email}
            onChange={(e) => setF({ ...f, email: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ms-phone">Phone</Label>
          <Input
            id="ms-phone"
            value={f.phone}
            onChange={(e) => setF({ ...f, phone: e.target.value })}
          />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="ms-desc">Description</Label>
          <Textarea
            id="ms-desc"
            rows={3}
            value={f.description}
            onChange={(e) => setF({ ...f, description: e.target.value })}
          />
        </div>
        <div className="sm:col-span-2">
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : "Save main store"}
          </Button>
        </div>
      </form>
    </details>
  );
}
