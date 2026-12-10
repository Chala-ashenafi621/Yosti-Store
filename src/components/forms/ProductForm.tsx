import { useState, type FormEvent } from "react";
import { Loader2, Upload } from "lucide-react";
import type { ProductFormData } from "@/types/product";
import { useStore } from "@/context/StoreContext";
import type { FormErrors } from "@/services/productService";
import { saveImage } from "@/services/imageService";
import { ProductImage } from "@/components/products/ProductImage";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && (
        <p id={`${id}-err`} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

export function ProductForm({
  initial,
  allowedCategories,
  submitLabel,
  approvalNotice,
  validate,
  onSubmit,
}: {
  initial: ProductFormData;
  allowedCategories: string[];
  submitLabel: string;
  approvalNotice?: React.ReactNode;
  validate: (f: ProductFormData) => FormErrors;
  onSubmit: (f: ProductFormData) => Promise<boolean> | boolean;
}) {
  const { categories } = useStore();
  const [f, setF] = useState(initial);
  const [errors, setErrors] = useState<FormErrors>({});
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof ProductFormData>(k: K, v: ProductFormData[K]) =>
    setF((p) => ({ ...p, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validate(f);
    if (f.category && !allowedCategories.includes(f.category))
      errs.category = "Your store is not allowed to sell in this category.";
    setErrors(errs);
    if (Object.keys(errs).length === 0) {
      setSaving(true);
      try {
        await onSubmit(f);
      } finally {
        setSaving(false);
      }
    }
  };

  const upload = async (file?: File) => {
    if (!file) return;
    setUploadError("");
    setUploading(true);
    try {
      set("image", await saveImage(file));
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  };

  const inv = (k: keyof ProductFormData) =>
    errors[k] ? { "aria-invalid": true, "aria-describedby": `${k}-err` } : {};

  return (
    <form onSubmit={submit} noValidate className="grid gap-6 lg:grid-cols-[1fr_280px]">
      <div className="space-y-4 rounded-2xl border bg-card p-6 shadow-card">
        {approvalNotice}
        <Field id="name" label="Product name" error={errors.name}>
          <Input
            id="name"
            value={f.name}
            onChange={(e) => set("name", e.target.value)}
            {...inv("name")}
          />
        </Field>
        <Field id="description" label="Description" error={errors.description}>
          <Textarea
            id="description"
            rows={4}
            value={f.description}
            onChange={(e) => set("description", e.target.value)}
            {...inv("description")}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="price" label="Price (ETB)" error={errors.price}>
            <Input
              id="price"
              type="number"
              min="1"
              value={f.price}
              onChange={(e) => set("price", e.target.value)}
              {...inv("price")}
            />
          </Field>
          <Field id="originalPrice" label="Original price (optional)" error={errors.originalPrice}>
            <Input
              id="originalPrice"
              type="number"
              min="1"
              value={f.originalPrice}
              onChange={(e) => set("originalPrice", e.target.value)}
              {...inv("originalPrice")}
            />
          </Field>
          <Field id="category" label="Category" error={errors.category}>
            <select
              id="category"
              value={f.category}
              onChange={(e) => set("category", e.target.value as ProductFormData["category"])}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              {...inv("category")}
            >
              <option value="">Select a category</option>
              {categories
                .filter((c) => allowedCategories.includes(c.id))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field id="stock" label="Stock quantity" error={errors.stock}>
            <Input
              id="stock"
              type="number"
              min="0"
              value={f.stock}
              onChange={(e) => set("stock", e.target.value)}
              {...inv("stock")}
            />
          </Field>
          <Field id="sku" label="SKU" error={errors.sku}>
            <Input
              id="sku"
              value={f.sku}
              onChange={(e) => set("sku", e.target.value)}
              placeholder="SF-ELE-200"
              {...inv("sku")}
            />
          </Field>
          <Field id="status" label="Status">
            <select
              id="status"
              value={f.status}
              onChange={(e) => set("status", e.target.value as ProductFormData["status"])}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="active">Active (visible in shop)</option>
              <option value="draft">Draft (hidden)</option>
            </select>
          </Field>
        </div>
        <Field id="tags" label="Tags (comma separated)">
          <Input id="tags" value={f.tags} onChange={(e) => set("tags", e.target.value)} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={f.featured} onCheckedChange={(v) => set("featured", v === true)} />{" "}
          Feature on homepage
        </label>
      </div>

      <div className="space-y-4">
        <div className="rounded-2xl border bg-card p-5 shadow-card">
          <p className="mb-3 text-sm font-semibold">Product image</p>
          {f.image ? (
            <ProductImage src={f.image} alt="Preview" className="aspect-square w-full rounded-xl" />
          ) : (
            <div className="flex aspect-square items-center justify-center rounded-xl bg-muted text-sm text-muted-foreground">
              No image yet
            </div>
          )}
          <label className="mt-3 flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed p-3 text-sm hover:bg-muted">
            {uploading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            Upload image
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(e) => upload(e.target.files?.[0])}
            />
          </label>
          <Input
            className="mt-3"
            aria-label="Image URL"
            placeholder="…or paste an image URL"
            value={f.image.startsWith("sb:") || f.image.startsWith("idb:") ? "" : f.image}
            onChange={(e) => set("image", e.target.value)}
          />
          {(uploadError || errors.image) && (
            <p className="mt-2 text-xs text-destructive">{uploadError || errors.image}</p>
          )}
        </div>
        <Button type="submit" size="lg" className="w-full" disabled={uploading || saving}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
