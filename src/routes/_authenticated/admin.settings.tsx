import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Mail, MailCheck } from "lucide-react";
import { toast } from "sonner";
import {
  getAppSettings,
  getEmailOverview,
  setEmailConfirmationRequired,
} from "@/lib/appSettings.functions";
import { PageTitle } from "@/components/dashboard/DashboardShell";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { formatDate } from "@/utils/format";
import { useI18n } from "@/i18n/I18nProvider";
import { LanguageSettings } from "@/components/common/LanguageSelector";

const settingsQuery = queryOptions({ queryKey: ["app-settings"], queryFn: () => getAppSettings() });
const emailQuery = queryOptions({
  queryKey: ["email-overview"],
  queryFn: () => getEmailOverview(),
});

export const Route = createFileRoute("/_authenticated/admin/settings")({
  head: () => ({
    meta: [
      { title: "Settings — Yosti Store admin" },
      { name: "description", content: "Control how new Yosti Store accounts are created." },
      { property: "og:title", content: "Settings — Yosti Store admin" },
      { property: "og:description", content: "Control how new Yosti Store accounts are created." },
    ],
  }),
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.ensureQueryData(settingsQuery),
      context.queryClient.ensureQueryData(emailQuery),
    ]);
  },
  component: AdminSettings,
});

function AdminSettings() {
  const { data } = useSuspenseQuery(settingsQuery);
  const { data: emailOverview } = useSuspenseQuery(emailQuery);
  const { t, tx } = useI18n();
  const qc = useQueryClient();
  const save = useServerFn(setEmailConfirmationRequired);
  const [busy, setBusy] = useState(false);
  if (!data) return <p className="text-muted-foreground">{t("errors.adminRequired")}</p>;
  const on = data.requireEmailConfirmation;

  const toggle = async (required: boolean) => {
    setBusy(true);
    const r = await save({ data: { required } }).catch(() => ({
      ok: false as const,
      error: "Could not reach the server.",
    }));
    setBusy(false);
    if (!r.ok) return toast.error(tx(r.error));
    await qc.invalidateQueries({ queryKey: settingsQuery.queryKey });
    toast.success(required ? t("account.toastConfirmOn") : t("account.toastConfirmOff"));
  };

  return (
    <>
      <PageTitle title={t("account.settings")} sub={t("account.adminSettingsSub")} />
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        {t("account.yourPreferences")}
      </h2>
      <div className="max-w-2xl">
        <LanguageSettings />
      </div>
      <h2 className="mb-3 mt-8 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        {t("account.newAccounts")}
      </h2>
      <div className="max-w-2xl rounded-2xl border bg-card p-6">
        <div className="flex items-start gap-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
            <MailCheck className="h-5 w-5" />
          </span>
          <div className="flex-1">
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="require-confirmation" className="text-base font-semibold">
                {t("account.requireConfirmation")}
              </Label>
              <Switch
                id="require-confirmation"
                checked={on}
                disabled={busy}
                onCheckedChange={toggle}
              />
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              {on ? t("account.confirmOn") : t("account.confirmOff")}
            </p>
            <p className="mt-3 text-xs text-muted-foreground">
              {t("account.appliesNote", { date: formatDate(data.updatedAt) })}
            </p>
          </div>
        </div>
      </div>

      <h2 className="mb-3 mt-8 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        {t("dashboard.emailDeliveryTitle")}
      </h2>
      <div className="max-w-2xl rounded-2xl border bg-card p-6">
        <div className="flex items-start gap-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
            <Mail className="h-5 w-5" />
          </span>
          <div className="flex-1">
            <div className="flex items-center justify-between gap-3">
              <p className="text-base font-semibold">{t("dashboard.transactionalEmailProvider")}</p>
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  emailOverview?.configured
                    ? "bg-primary/15 text-primary"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                {emailOverview?.configured
                  ? t("dashboard.emailConfigured")
                  : t("dashboard.emailNotConfigured")}
              </span>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              {emailOverview?.configured
                ? t("dashboard.emailConfiguredDesc")
                : t("dashboard.emailNotConfiguredDesc")}
            </p>
            {emailOverview && emailOverview.recentEvents.length > 0 && (
              <div className="mt-4 space-y-2 border-t pt-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {t("dashboard.recentEmailEvents")}
                </p>
                <div className="divide-y rounded-xl border">
                  {emailOverview.recentEvents.slice(0, 8).map((ev) => (
                    <div
                      key={ev.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium">{ev.subject}</p>
                        <p className="text-muted-foreground">
                          {ev.recipient} · {ev.event_type} · {formatDate(ev.created_at)}
                        </p>
                      </div>
                      <span className="rounded-full bg-secondary px-2 py-0.5 font-medium">
                        {ev.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
