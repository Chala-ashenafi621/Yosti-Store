import { createFileRoute, Link } from "@tanstack/react-router";
import { UserRound } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import { PageTitle } from "@/components/dashboard/DashboardShell";
import { LanguageSettings } from "@/components/common/LanguageSelector";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/merchant/account")({
  head: () => ({
    meta: [
      { title: "Account settings — Yosti Store merchant" },
      {
        name: "description",
        content: "Choose the language for your Yosti Store merchant account.",
      },
      { property: "og:title", content: "Account settings — Yosti Store merchant" },
      {
        property: "og:description",
        content: "Personal preferences for your Yosti Store merchant account.",
      },
    ],
  }),
  component: MerchantAccountSettings,
});

function MerchantAccountSettings() {
  const { t } = useI18n();
  return (
    <>
      <PageTitle title={t("account.accountSettingsTitle")} sub={t("account.accountSettingsSub")} />
      <div className="grid max-w-2xl gap-6">
        <LanguageSettings />
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-6 shadow-card">
          <p className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
            <UserRound className="h-4 w-4 shrink-0 text-primary" />
            {t("account.profileLinkText")}
          </p>
          <Button asChild variant="outline">
            <Link to="/profile">{t("account.openProfile")}</Link>
          </Button>
        </div>
      </div>
    </>
  );
}
