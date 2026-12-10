import { Star } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";

export function Rating({ value, count }: { value: number; count?: number }) {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-1 text-sm" aria-label={t("shop.ratedOutOf5", { value })}>
      <Star className="h-4 w-4 fill-highlight text-highlight" />
      <span className="font-semibold">{value > 0 ? value.toFixed(1) : t("shop.newRating")}</span>
      {count !== undefined && count > 0 && <span className="text-muted-foreground">({count})</span>}
    </div>
  );
}
