const etb = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

export const formatPrice = (n: number) => `ETB ${etb.format(n)}`;

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export const discountPct = (price: number, original?: number) =>
  original && original > price ? Math.round((1 - price / original) * 100) : 0;
