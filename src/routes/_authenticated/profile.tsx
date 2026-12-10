import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Bell, KeyRound, Link2, Loader2, ShieldCheck, Unlink, UserRound } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import {
  fetchAuthMethods,
  linkGoogleToCurrentAccount,
  setInitialPassword,
  unlinkGoogleFromCurrentAccount,
} from "@/integrations/supabase/mockClient";
import { useAuth } from "@/context/AuthContext";
import { useRealtime } from "@/context/RealtimeContext";
import { passwordSchema } from "@/services/authRules";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/utils/format";
import { useI18n } from "@/i18n/I18nProvider";
import { roleLabel } from "@/i18n/helpers";
import { LanguageSettings } from "@/components/common/LanguageSelector";

export const Route = createFileRoute("/_authenticated/profile")({
  head: () => ({
    meta: [
      { title: "My profile — Yosti Store" },
      { name: "description", content: "Update your Yosti Store name and password." },
      { property: "og:title", content: "My profile — Yosti Store" },
      { property: "og:description", content: "Manage your Yosti Store account." },
    ],
  }),
  component: Profile,
});

function Profile() {
  const { user, refresh } = useAuth();
  const { preferences, updatePreferences } = useRealtime();
  const { t, tx } = useI18n();
  const [name, setName] = useState(user?.name ?? "");
  const [nameErr, setNameErr] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [prefBusy, setPrefBusy] = useState(false);

  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const [pwErr, setPwErr] = useState("");
  const [savingPw, setSavingPw] = useState(false);

  const [initPw, setInitPw] = useState({ next: "", confirm: "" });
  const [initPwErr, setInitPwErr] = useState("");
  const [savingInitPw, setSavingInitPw] = useState(false);

  const [methods, setMethods] = useState({
    hasPassword: user?.hasPassword ?? true,
    googleLinked: user?.googleLinked ?? false,
  });
  const [methodPw, setMethodPw] = useState("");
  const [methodErr, setMethodErr] = useState("");
  const [methodBusy, setMethodBusy] = useState(false);

  useEffect(() => setName(user?.name ?? ""), [user?.name]);
  useEffect(() => {
    setMethods({
      hasPassword: user?.hasPassword ?? true,
      googleLinked: user?.googleLinked ?? false,
    });
  }, [user?.hasPassword, user?.googleLinked]);
  useEffect(() => {
    if (!user?.id) return;
    void fetchAuthMethods().then((res) => {
      if (res.ok) {
        setMethods({ hasPassword: res.hasPassword, googleLinked: res.googleLinked });
      }
    });
  }, [user?.id]);

  if (!user) return null;

  const saveName = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = z
      .string()
      .trim()
      .min(2, "Name must be at least 2 characters.")
      .max(100, "Name must be at most 100 characters.")
      .safeParse(name);
    if (!parsed.success) return setNameErr(parsed.error.issues[0]?.message ?? "Invalid name.");
    setNameErr("");
    setSavingName(true);
    const { error } = await supabase
      .from("profiles")
      .update({ display_name: parsed.data })
      .eq("id", user.id);
    setSavingName(false);
    if (error) return toast.error(t("errors.nameSaveFailed"));
    await refresh();
    toast.success(t("account.profileUpdated"));
  };

  const savePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!pw.current) return setPwErr("Enter your current password.");
    const parsed = passwordSchema.safeParse(pw.next);
    if (!parsed.success)
      return setPwErr(parsed.error.issues[0]?.message ?? "Choose a stronger password.");
    if (pw.next !== pw.confirm) return setPwErr("New passwords must match.");
    setPwErr("");
    setSavingPw(true);
    const { error } = await supabase.auth.updateUser({
      password: pw.next,
      current_password: pw.current,
    });
    setSavingPw(false);
    if (error) return setPwErr(error.message);
    setPw({ current: "", next: "", confirm: "" });
    await refresh();
    toast.success(t("account.passwordChanged"));
  };

  const saveInitialPassword = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = passwordSchema.safeParse(initPw.next);
    if (!parsed.success)
      return setInitPwErr(parsed.error.issues[0]?.message ?? "Choose a stronger password.");
    if (initPw.next !== initPw.confirm) return setInitPwErr("New passwords must match.");
    setInitPwErr("");
    setSavingInitPw(true);
    const res = await setInitialPassword(initPw.next);
    setSavingInitPw(false);
    if (!res.ok) return setInitPwErr(res.error);
    setInitPw({ next: "", confirm: "" });
    setMethods((prev) => ({ ...prev, hasPassword: true }));
    await refresh();
    toast.success(t("account.passwordSet"));
  };

  const handleLinkGoogle = async (e: FormEvent) => {
    e.preventDefault();
    if (methods.hasPassword && !methodPw) {
      setMethodErr("Enter your current password.");
      return;
    }
    setMethodErr("");
    setMethodBusy(true);
    try {
      const [{ signInWithPopup, signOut }, { auth, googleAuthProvider }] = await Promise.all([
        import("firebase/auth"),
        import("@/lib/firebase"),
      ]);
      const cred = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await cred.user.getIdToken();
      const res = await linkGoogleToCurrentAccount({
        idToken,
        currentPassword: methods.hasPassword ? methodPw : undefined,
      });
      await signOut(auth).catch(() => undefined);
      if (!res.ok) {
        setMethodErr(res.error);
        return;
      }
      setMethodPw("");
      setMethods((prev) => ({ ...prev, googleLinked: true }));
      await refresh();
      toast.success(t("account.googleLinkedToast"));
    } catch (err) {
      const code = (err as { code?: string })?.code ?? "";
      if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
        setMethodErr("Google sign-in was cancelled.");
      } else {
        setMethodErr(err instanceof Error ? err.message : "Could not connect Google Sign-In.");
      }
    } finally {
      setMethodBusy(false);
    }
  };

  const handleUnlinkGoogle = async (e: FormEvent) => {
    e.preventDefault();
    if (!methodPw) {
      setMethodErr("Enter your current password.");
      return;
    }
    setMethodErr("");
    setMethodBusy(true);
    const res = await unlinkGoogleFromCurrentAccount(methodPw);
    setMethodBusy(false);
    if (!res.ok) {
      setMethodErr(res.error);
      return;
    }
    setMethodPw("");
    setMethods((prev) => ({ ...prev, googleLinked: false }));
    await refresh();
    toast.success(t("account.googleUnlinkedToast"));
  };

  return (
    <div className="container-page max-w-3xl py-10">
      <h1 className="text-3xl font-bold">{t("account.profileTitle")}</h1>
      <p className="mt-1 break-words text-muted-foreground">
        {user.email} · {roleLabel(t, user.role)} ·{" "}
        {t("account.memberSince", { date: formatDate(user.createdAt) })}
      </p>
      <div className="mt-8 grid gap-6">
        <form onSubmit={saveName} noValidate className="rounded-2xl border bg-card p-6 shadow-card">
          <h2 className="flex items-center gap-2 font-semibold">
            <UserRound className="h-4 w-4 text-primary" />
            {t("account.personalDetails")}
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="name">{t("auth.fullName")}</Label>
              <Input
                id="name"
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={!!nameErr}
              />
              {nameErr && <p className="text-xs text-destructive">{tx(nameErr)}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="email">{t("auth.email")}</Label>
              <Input id="email" value={user.email} disabled />
            </div>
          </div>
          <Button type="submit" className="mt-4" disabled={savingName}>
            {savingName && <Loader2 className="h-4 w-4 animate-spin" />}
            {t("common.save")}
          </Button>
        </form>

        {methods.hasPassword ? (
          <form
            onSubmit={savePassword}
            noValidate
            className="rounded-2xl border bg-card p-6 shadow-card"
          >
            <h2 className="flex items-center gap-2 font-semibold">
              <KeyRound className="h-4 w-4 text-primary" />
              {t("account.changePassword")}
            </h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              {(
                [
                  ["current", t("account.currentPassword"), "current-password"],
                  ["next", t("auth.newPassword"), "new-password"],
                  ["confirm", t("auth.confirmNewPassword"), "new-password"],
                ] as const
              ).map(([k, label, ac]) => (
                <div key={k} className="space-y-1.5">
                  <Label htmlFor={`pw-${k}`}>{label}</Label>
                  <Input
                    id={`pw-${k}`}
                    type="password"
                    autoComplete={ac}
                    maxLength={128}
                    value={pw[k]}
                    onChange={(e) => setPw({ ...pw, [k]: e.target.value })}
                  />
                </div>
              ))}
            </div>
            {pwErr && (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {tx(pwErr)}
              </p>
            )}
            <Button type="submit" className="mt-4" disabled={savingPw}>
              {savingPw && <Loader2 className="h-4 w-4 animate-spin" />}
              {t("auth.updatePassword")}
            </Button>
          </form>
        ) : (
          <form
            onSubmit={saveInitialPassword}
            noValidate
            className="rounded-2xl border bg-card p-6 shadow-card"
          >
            <h2 className="flex items-center gap-2 font-semibold">
              <KeyRound className="h-4 w-4 text-primary" />
              {t("account.setPassword")}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{t("account.setPasswordDesc")}</p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="init-pw-next">{t("auth.newPassword")}</Label>
                <Input
                  id="init-pw-next"
                  type="password"
                  autoComplete="new-password"
                  maxLength={128}
                  value={initPw.next}
                  onChange={(e) => setInitPw({ ...initPw, next: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="init-pw-confirm">{t("auth.confirmNewPassword")}</Label>
                <Input
                  id="init-pw-confirm"
                  type="password"
                  autoComplete="new-password"
                  maxLength={128}
                  value={initPw.confirm}
                  onChange={(e) => setInitPw({ ...initPw, confirm: e.target.value })}
                />
              </div>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{t("auth.passwordRules")}</p>
            {initPwErr && (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {tx(initPwErr)}
              </p>
            )}
            <Button type="submit" className="mt-4" disabled={savingInitPw}>
              {savingInitPw && <Loader2 className="h-4 w-4 animate-spin" />}
              {t("account.setPassword")}
            </Button>
          </form>
        )}

        <div className="rounded-2xl border bg-card p-6 shadow-card">
          <h2 className="flex items-center gap-2 font-semibold">
            <ShieldCheck className="h-4 w-4 text-primary" />
            {t("account.signInMethods")}
          </h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="flex items-center justify-between rounded-xl border bg-background/60 px-4 py-3 text-sm">
              <span>{t("account.emailPasswordMethod")}</span>
              <span className="font-medium text-muted-foreground">
                {methods.hasPassword ? t("account.methodActive") : t("account.methodNotSet")}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl border bg-background/60 px-4 py-3 text-sm">
              <span>{t("account.googleMethod")}</span>
              <span className="font-medium text-muted-foreground">
                {methods.googleLinked
                  ? t("account.methodConnected")
                  : t("account.methodNotConnected")}
              </span>
            </div>
          </div>

          {methods.googleLinked && !methods.hasPassword ? (
            <p className="mt-4 text-sm text-muted-foreground">
              {t("account.setPasswordFirstHint")}
            </p>
          ) : (
            <form
              onSubmit={methods.googleLinked ? handleUnlinkGoogle : handleLinkGoogle}
              noValidate
              className="mt-4 space-y-3"
            >
              <p className="text-sm text-muted-foreground">
                {methods.googleLinked ? t("account.unlinkGoogleHint") : t("account.linkGoogleHint")}
              </p>
              {methods.hasPassword && (
                <div className="max-w-xs space-y-1.5">
                  <Label htmlFor="method-pw">{t("account.currentPassword")}</Label>
                  <Input
                    id="method-pw"
                    type="password"
                    autoComplete="current-password"
                    maxLength={128}
                    value={methodPw}
                    onChange={(e) => setMethodPw(e.target.value)}
                  />
                </div>
              )}
              {methodErr && (
                <p role="alert" className="text-sm text-destructive">
                  {tx(methodErr)}
                </p>
              )}
              <Button
                type="submit"
                variant={methods.googleLinked ? "outline" : "default"}
                disabled={methodBusy}
              >
                {methodBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : methods.googleLinked ? (
                  <Unlink className="h-4 w-4" />
                ) : (
                  <Link2 className="h-4 w-4" />
                )}
                {methods.googleLinked ? t("account.unlinkGoogle") : t("account.linkGoogle")}
              </Button>
            </form>
          )}
        </div>

        <div className="rounded-2xl border bg-card p-6 shadow-card">
          <h2 className="flex items-center gap-2 font-semibold">
            <Bell className="h-4 w-4 text-primary" />
            {t("messaging.notificationPreferencesTitle")}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("messaging.notificationPreferencesDesc")}
          </p>
          <div className="mt-4 space-y-3">
            {(
              [
                ["inAppProductUpdates", t("messaging.prefInAppProduct")],
                ["emailProductUpdates", t("messaging.prefEmailProduct")],
                ["inAppOrderUpdates", t("messaging.prefInAppOrders")],
                ["inAppMessages", t("messaging.prefInAppMessages")],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-3 text-sm">
                <Checkbox
                  checked={preferences[key]}
                  disabled={prefBusy}
                  onCheckedChange={async (checked) => {
                    setPrefBusy(true);
                    const ok = await updatePreferences({ [key]: checked === true });
                    setPrefBusy(false);
                    if (ok) toast.success(t("messaging.preferencesSaved"));
                    else toast.error(t("errors.tryAgain"));
                  }}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </div>

        <div id="settings" className="scroll-mt-24">
          <h2 className="mb-3 text-xl font-bold">{t("account.settings")}</h2>
          <LanguageSettings />
        </div>
      </div>
    </div>
  );
}
