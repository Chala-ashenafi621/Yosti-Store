import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, KeyRound, Loader2, MailCheck, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import {
  getRecoveryStatus,
  recoverOwnerAccount,
  type RecoveryStatus,
} from "@/lib/accountRecovery.functions";
import { passwordSchema } from "@/services/authRules";
import { AuthCard, AuthShell } from "@/components/auth/AuthShell";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/I18nProvider";

export const Route = createFileRoute("/forgot-password")({
  head: () => ({
    meta: [
      { title: "Reset your password — Yosti Store" },
      { name: "description", content: "Get a link to reset your Yosti Store account password." },
      { property: "og:title", content: "Reset your password — Yosti Store" },
      { property: "og:description", content: "Get a link to reset your Yosti Store password." },
    ],
  }),
  component: ForgotPassword,
});

function ForgotPassword() {
  const { t, tx } = useI18n();
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const [recoveryStatus, setRecoveryStatus] = useState<RecoveryStatus | null>(null);
  const [target, setTarget] = useState<"admin" | "merchant">("admin");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [secret, setSecret] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [recoveryError, setRecoveryError] = useState("");
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryDone, setRecoveryDone] = useState<string | null>(null);

  useEffect(() => {
    void getRecoveryStatus()
      .then((st) => {
        setRecoveryStatus(st);
        setOwnerEmail(st.adminEmail);
      })
      .catch(() => setRecoveryStatus(null));
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = z
      .string()
      .trim()
      .email("Enter a valid email address.")
      .max(255)
      .safeParse(email);
    if (!parsed.success)
      return setError(parsed.error.issues[0]?.message ?? "Enter a valid email address.");
    setError("");
    setBusy(true);
    const { error: err } = await supabase.auth.resetPasswordForEmail(parsed.data, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setBusy(false);
    if (err && !/rate limit/i.test(err.message))
      return setError("Could not send the email right now. Please try again shortly.");
    if (err) return setError("Too many requests. Please wait a few minutes and try again.");
    setSent(true);
  };

  const submitOwnerRecovery = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = passwordSchema.safeParse(newPassword);
    if (!parsed.success) {
      return setRecoveryError(parsed.error.issues[0]?.message ?? "Choose a stronger password.");
    }
    if (newPassword !== confirmPassword) {
      return setRecoveryError("Passwords must match.");
    }
    setRecoveryError("");
    setRecoveryBusy(true);
    try {
      const activeTarget = recoveryStatus?.hasRecoverySecret ? target : "admin";
      const nextEmail = ownerEmail.trim().toLowerCase();
      const res = await recoverOwnerAccount({
        data: {
          target: activeTarget,
          recoverySecret: recoveryStatus?.hasRecoverySecret ? secret : undefined,
          newEmail: nextEmail || undefined,
          newPassword,
          confirmPassword,
        },
      });
      if (!res.ok) {
        setRecoveryError(res.error);
        return;
      }
      const recoveredEmail =
        nextEmail ||
        (activeTarget === "admin" ? recoveryStatus?.adminEmail : recoveryStatus?.merchantEmail);
      setNewPassword("");
      setConfirmPassword("");
      setSecret("");
      setRecoveryDone(recoveredEmail ?? activeTarget);
      toast.success("Credentials updated. You can log in now.");
      const updated = await getRecoveryStatus().catch(() => null);
      if (updated) setRecoveryStatus(updated);
    } catch {
      setRecoveryError("Could not update password. Please try again.");
    } finally {
      setRecoveryBusy(false);
    }
  };

  const showOwnerRecovery = Boolean(
    recoveryStatus && (recoveryStatus.canClaimAdmin || recoveryStatus.hasRecoverySecret),
  );

  return (
    <AuthShell>
      <AuthCard>
        {sent ? (
          <div className="text-center">
            <MailCheck className="mx-auto h-12 w-12 text-primary" />
            <h2 className="mt-4 font-display text-2xl font-bold">{t("auth.checkInbox")}</h2>
            <p className="mt-2 break-words text-sm text-muted-foreground">
              {t("auth.resetSent", { email })}
            </p>
          </div>
        ) : (
          <>
            <h2 className="font-display text-2xl font-bold">{t("auth.forgotTitle")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t("auth.forgotSub")}</p>
            <form onSubmit={submit} noValidate className="mt-6 space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="email">{t("auth.email")}</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="example@gmail.com"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-11"
                />
                {error && <p className="text-xs text-destructive">{tx(error)}</p>}
              </div>
              <Button type="submit" size="lg" className="w-full rounded-full" disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                {t("auth.sendResetLink")}
              </Button>
            </form>
          </>
        )}

        {(showOwnerRecovery || recoveryDone) && (
          <div className="mt-8 border-t pt-6">
            {recoveryDone ? (
              <div className="space-y-3 rounded-xl bg-primary-soft p-4 text-sm">
                <p className="flex items-center gap-2 font-semibold text-primary">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  Password set for {recoveryDone}
                </p>
                <p className="text-xs text-muted-foreground">
                  Log in with your new password. Once signed in as Admin, you can update the
                  merchant and customer passwords under Admin → Users.
                </p>
                <Button asChild size="sm" className="w-full rounded-full">
                  <Link to="/auth">Log in now</Link>
                </Button>
              </div>
            ) : (
              recoveryStatus && (
                <form onSubmit={submitOwnerRecovery} noValidate className="space-y-3">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <KeyRound className="h-4 w-4 text-primary" />
                    {recoveryStatus.hasRecoverySecret
                      ? "Owner account recovery"
                      : "First-run setup: Claim Admin password"}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {recoveryStatus.hasRecoverySecret
                      ? "Enter your ADMIN_RECOVERY_SECRET to reset the Admin or Merchant password."
                      : `Set an initial password for ${recoveryStatus.adminEmail}. This one-time setup locks immediately after use.`}
                  </p>

                  {recoveryStatus.hasRecoverySecret && (
                    <>
                      <div className="space-y-1">
                        <Label htmlFor="recovery-target">Account</Label>
                        <select
                          id="recovery-target"
                          value={target}
                          onChange={(e) => {
                            const nextTarget = e.target.value as "admin" | "merchant";
                            setTarget(nextTarget);
                            setOwnerEmail(
                              nextTarget === "admin"
                                ? recoveryStatus.adminEmail
                                : recoveryStatus.merchantEmail,
                            );
                          }}
                          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                        >
                          <option value="admin">Admin ({recoveryStatus.adminEmail})</option>
                          <option value="merchant">
                            Merchant ({recoveryStatus.merchantEmail})
                          </option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="recovery-email">Login email</Label>
                        <Input
                          id="recovery-email"
                          type="email"
                          autoComplete="email"
                          value={ownerEmail}
                          onChange={(e) => setOwnerEmail(e.target.value)}
                          className="h-10"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="recovery-secret">Recovery secret</Label>
                        <Input
                          id="recovery-secret"
                          type="password"
                          value={secret}
                          onChange={(e) => setSecret(e.target.value)}
                          className="h-10"
                        />
                      </div>
                    </>
                  )}

                  <div className="space-y-1">
                    <Label htmlFor="owner-new-pw">{t("auth.newPassword")}</Label>
                    <Input
                      id="owner-new-pw"
                      type="password"
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="h-10"
                    />
                    <p className="text-xs text-muted-foreground">{t("auth.passwordRules")}</p>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="owner-confirm-pw">{t("auth.confirmNewPassword")}</Label>
                    <Input
                      id="owner-confirm-pw"
                      type="password"
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="h-10"
                    />
                  </div>
                  {recoveryError && (
                    <p role="alert" className="text-xs text-destructive">
                      {tx(recoveryError)}
                    </p>
                  )}
                  <Button
                    type="submit"
                    variant="secondary"
                    className="w-full rounded-full"
                    disabled={recoveryBusy}
                  >
                    {recoveryBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                    {recoveryStatus.hasRecoverySecret
                      ? "Reset selected password"
                      : "Claim Admin password"}
                  </Button>
                </form>
              )
            )}
          </div>
        )}

        <Link
          to="/auth"
          className="mt-6 flex items-center justify-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          {t("auth.backToLogin")}
        </Link>
      </AuthCard>
    </AuthShell>
  );
}
