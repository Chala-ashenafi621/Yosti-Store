import { useEffect, useRef, useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { verifyMockRecoveryToken } from "@/integrations/supabase/mockClient";
import { useAuth } from "@/context/AuthContext";
import { passwordSchema } from "@/services/authRules";
import { AuthCard, AuthShell } from "@/components/auth/AuthShell";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/I18nProvider";

export const Route = createFileRoute("/reset-password")({
  validateSearch: (s) => z.object({ token: z.string().optional() }).parse(s),
  head: () => ({
    meta: [
      { title: "Choose a new password — Yosti Store" },
      { name: "description", content: "Set a new password for your Yosti Store account." },
      { property: "og:title", content: "Choose a new password — Yosti Store" },
      { property: "og:description", content: "Set a new password for your Yosti Store account." },
    ],
  }),
  component: ResetPassword,
});

function ResetPassword() {
  const { token } = Route.useSearch();
  const navigate = useNavigate();
  const { refresh } = useAuth();
  const { t, tx } = useI18n();
  const [hasSession, setHasSession] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const verifiedTokenRef = useRef<string | null>(null);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" || session) setHasSession(true);
    });
    if (token) {
      if (verifiedTokenRef.current === token) {
        setHasSession(true);
      } else {
        verifiedTokenRef.current = token;
        void verifyMockRecoveryToken(token).then((ok) => {
          setHasSession(ok);
          if (ok && typeof window !== "undefined") {
            window.history.replaceState({}, "", "/reset-password");
          }
        });
      }
    } else if (!verifiedTokenRef.current) {
      void supabase.auth.getSession().then(({ data }) => setHasSession((v) => v ?? !!data.session));
    }
    return () => sub.subscription.unsubscribe();
  }, [token]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = passwordSchema.safeParse(password);
    if (!parsed.success)
      return setError(parsed.error.issues[0]?.message ?? "Choose a stronger password.");
    if (password !== confirm) return setError("Passwords must match.");
    setError("");
    setBusy(true);
    const { error: err } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (err) return setError(err.message);
    await refresh();
    toast.success(t("auth.passwordUpdated"));
    await navigate({ to: "/", replace: true });
  };

  return (
    <AuthShell>
      <AuthCard>
        <h2 className="font-display text-2xl font-bold">{t("auth.resetTitle")}</h2>
        {hasSession === false ? (
          <p className="mt-3 text-sm text-muted-foreground">{t("auth.resetInvalid")}</p>
        ) : (
          <form onSubmit={submit} noValidate className="mt-6 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="password">{t("auth.newPassword")}</Label>
              <Input
                id="password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-11"
              />
              <p className="text-xs text-muted-foreground">{t("auth.passwordRules")}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirm">{t("auth.confirmNewPassword")}</Label>
              <Input
                id="confirm"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className="h-11"
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {tx(error)}
              </p>
            )}
            <Button
              type="submit"
              size="lg"
              className="w-full rounded-full"
              disabled={busy || hasSession === null}
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {t("auth.updatePassword")}
            </Button>
          </form>
        )}
      </AuthCard>
    </AuthShell>
  );
}
