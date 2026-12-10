// @vitest-environment node
import { describe, expect, it } from "vitest";
import { en } from "@/i18n/locales/en";
import { am } from "@/i18n/locales/am";
import { om } from "@/i18n/locales/om";
import { validateProductForm } from "@/services/productService";
import { executeMockQuery, resetMockDbForTest } from "@/integrations/supabase/mockStore.server";

describe("Yosti Store i18n parity, branding & category validation", () => {
  it("provides identical translation keys across en, am, and om without legacy Storeifly copy", () => {
    const locales = { en, am, om } as const;
    const enSections = Object.keys(en).sort();
    expect(Object.keys(am).sort()).toEqual(enSections);
    expect(Object.keys(om).sort()).toEqual(enSections);

    for (const section of enSections) {
      const enKeys = Object.keys((en as Record<string, Record<string, string>>)[section]).sort();
      for (const [lang, bundle] of Object.entries(locales)) {
        const sectionObj = (bundle as Record<string, Record<string, string>>)[section];
        expect(Object.keys(sectionObj).sort(), `${lang}.${section} keys`).toEqual(enKeys);
        for (const k of enKeys) {
          const val = sectionObj[k];
          expect(val.trim().length, `${lang}.${section}.${k} non-empty`).toBeGreaterThan(0);
          expect(val, `${lang}.${section}.${k} branding`).not.toMatch(/Storeifly/i);
        }
      }
    }
  });

  it("supports dynamic category IDs in validateProductForm when provided", () => {
    const form = {
      name: "Handcrafted Leather Bag",
      description: "Full-grain Ethiopian leather satchel made by artisans.",
      price: "2800",
      originalPrice: "",
      category: "artisan-crafts" as never,
      stock: "12",
      sku: "YS-ART-001",
      tags: "handmade",
      featured: false,
      status: "active" as const,
      image: "/images/fashion-1.jpg",
    };

    const staticErrors = validateProductForm(form, []);
    expect(staticErrors.category).toBe("Choose a valid category.");

    const dynamicErrors = validateProductForm(form, [], undefined, ["fashion", "artisan-crafts"]);
    expect(dynamicErrors.category).toBeUndefined();
    expect(Object.keys(dynamicErrors)).toHaveLength(0);
  });

  it("serves active sorted categories from mockStore query layer", () => {
    resetMockDbForTest();
    const res = executeMockQuery(
      {
        action: "select",
        table: "categories",
        selectCols: "*",
        filters: [],
        order: { column: "sort_order", ascending: true },
      },
      null,
    );
    expect(res.error).toBeNull();
    const rows = res.data as { id: string; name: string; active: boolean }[];
    expect(rows.length).toBe(10);
    expect(rows.every((r) => r.active)).toBe(true);
    expect(rows[0].id).toBe("electronics");
  });
});
