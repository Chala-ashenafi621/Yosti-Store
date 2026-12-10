import { useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { FolderTree, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/context/StoreContext";
import { PageTitle } from "@/components/dashboard/DashboardShell";
import { ProductImage } from "@/components/products/ProductImage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/i18n/I18nProvider";
import { categoryName } from "@/i18n/helpers";

export const Route = createFileRoute("/_authenticated/admin/categories")({
  head: () => ({
    meta: [
      { title: "Categories — Yosti Store admin" },
      { name: "description", content: "Manage product categories in Yosti Store." },
    ],
  }),
  component: AdminCategories,
});

function AdminCategories() {
  const { allCategories, allProducts, upsertCategory, deleteCategory } = useStore();
  const { t, tx } = useI18n();

  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [image, setImage] = useState("/images/cat-electronics.jpg");
  const [sortOrder, setSortOrder] = useState("0");
  const [active, setActive] = useState(true);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  const resetForm = () => {
    setId("");
    setName("");
    setDescription("");
    setImage("/images/cat-electronics.jpg");
    setSortOrder(String(allCategories.length));
    setActive(true);
    setEditing(false);
  };

  const startEdit = (c: (typeof allCategories)[number]) => {
    setId(c.id);
    setName(c.name);
    setDescription(c.description);
    setImage(c.image);
    setSortOrder(String(c.sortOrder));
    setActive(c.active);
    setEditing(true);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const slug = id
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-|-$/g, "");
    if (!slug || slug.length < 2) {
      toast.error(t("dashboard.categorySlugInvalid"));
      return;
    }
    if (name.trim().length < 2) {
      toast.error(t("dashboard.categoryNameInvalid"));
      return;
    }
    setBusy(true);
    const res = await upsertCategory({
      id: slug,
      name: name.trim(),
      description: description.trim(),
      image: image.trim() || "/images/cat-electronics.jpg",
      sortOrder: Number.parseInt(sortOrder, 10) || 0,
      active,
    });
    setBusy(false);
    if (!res.ok) {
      toast.error(tx(res.error));
      return;
    }
    toast.success(editing ? t("dashboard.categorySaved") : t("dashboard.categoryCreated"));
    resetForm();
  };

  const handleDelete = async (catId: string) => {
    setBusy(true);
    const res = await deleteCategory(catId);
    setBusy(false);
    if (!res.ok) {
      toast.error(tx(res.error));
      return;
    }
    toast.success(t("dashboard.categoryDeleted"));
    if (id === catId) resetForm();
  };

  return (
    <>
      <PageTitle title={t("account.nav_categories")} sub={t("dashboard.adminCategoriesSub")} />

      <div className="grid gap-8 lg:grid-cols-[1fr_360px]">
        <div className="grid gap-4 sm:grid-cols-2">
          {allCategories.map((c) => {
            const count = allProducts.filter((p) => p.category === c.id).length;
            return (
              <div
                key={c.id}
                className="flex flex-col justify-between rounded-2xl border bg-card p-4 shadow-card"
              >
                <div className="flex gap-3">
                  <ProductImage
                    src={c.image}
                    alt={c.name}
                    className="h-16 w-16 shrink-0 rounded-xl border"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate font-semibold">{categoryName(t, c.id) || c.name}</p>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          c.active ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {c.active ? t("common.status_active") : t("common.status_draft")}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      /{c.id} · {t("shop.productsCount", { count })}
                    </p>
                    <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                      {c.description}
                    </p>
                  </div>
                </div>
                <div className="mt-4 flex justify-end gap-2">
                  <Button variant="outline" size="sm" onClick={() => startEdit(c)}>
                    <Pencil className="mr-1.5 h-3.5 w-3.5" />
                    {t("common.edit")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy || count > 0}
                    title={count > 0 ? t("dashboard.categoryInUse") : t("common.delete")}
                    onClick={() => void handleDelete(c.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        <form
          onSubmit={submit}
          noValidate
          className="h-fit space-y-4 rounded-2xl border bg-card p-6 shadow-card"
        >
          <div className="flex items-center gap-2 font-semibold">
            <FolderTree className="h-4 w-4 text-primary" />
            {editing ? t("dashboard.editCategory") : t("dashboard.addCategory")}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cat-id">{t("dashboard.categorySlug")}</Label>
            <Input
              id="cat-id"
              value={id}
              disabled={editing}
              placeholder="electronics"
              onChange={(e) => setId(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cat-name">{t("dashboard.categoryName")}</Label>
            <Input
              id="cat-name"
              value={name}
              placeholder="Electronics"
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cat-desc">{t("dashboard.categoryDesc")}</Label>
            <Textarea
              id="cat-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="cat-order">{t("dashboard.sortOrder")}</Label>
              <Input
                id="cat-order"
                type="number"
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value)}
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={active} onCheckedChange={setActive} />
                {t("common.status_active")}
              </label>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cat-image">{t("dashboard.categoryImage")}</Label>
            <Input
              id="cat-image"
              value={image}
              placeholder="/images/cat-electronics.jpg"
              onChange={(e) => setImage(e.target.value)}
            />
          </div>

          <div className="flex gap-2 pt-2">
            <Button type="submit" className="flex-1" disabled={busy}>
              <Plus className="mr-1.5 h-4 w-4" />
              {editing ? t("common.save") : t("dashboard.addCategory")}
            </Button>
            {editing && (
              <Button type="button" variant="outline" onClick={resetForm}>
                {t("common.cancel")}
              </Button>
            )}
          </div>
        </form>
      </div>
    </>
  );
}
