import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { z } from "zod";
import { useAuth } from "@/context/AuthContext";
import { verifyEmailToken } from "@/integrations/supabase/mockClient";
import { AuthCard, AuthShell } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/I18nProvider";

export const Route = createFileRoute("/verify-email")({
  validateSearch: (s) => z.object({ token: z.string().optional() }).parse(s),
  head: () => ({
    meta: [
      { title: "Verify email — Yosti Store" },
      { name: "description", content: "Confirm your email address for Yosti Store." },
    ],
  }),
  component: VerifyEmailPage,
});

function VerifyEmailPage() {
  const { token } = Route.useSearch();
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const { t, tx } = useI18n();
  const [status, setStatus] = useState<"loading" | "success" | "error">(
    token ? "loading" : "error",
  );
  const [error, setError] = useState(
    token ? "" : "Missing verification token. Open the link from your email inbox.",
  );

  useEffect(() => {
    if (!token) return;
    let alive = true;
    void verifyEmailToken(token).then(async (res) => {
      if (!alive) return;
      if (!res.ok) {
        setStatus("error");
        setError(res.error);
        return;
      }
      await refresh();
      setStatus("success");
    });
    return () => {
      alive = false;
    };
  }, [token, refresh]);

  return (
    <AuthShell>
      <AuthCard>
        {status === "loading" && (
          <div className="py-8 text-center">
            <Loader2 className="mx-auto h-10 w-10 animate-spin text-primary" />
            <p className="mt-4 text-sm text-muted-foreground">{t("common.loading")}</p>
          </div>
        )}
        {status === "success" && (
          <div className="text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-primary" />
            <h2 className="mt-4 font-display text-2xl font-bold">{t("auth.emailVerifiedTitle")}</h2>
            <p className="mt-2 text-sm text-muted-foreground">{t("auth.emailVerifiedText")}</p>
            <Button
              size="lg"
              className="mt-6 w-full rounded-full"
              onClick={() => void navigate({ to: "/", replace: true })}
            >
              {t("auth.startShopping")}
            </Button>
          </div>
        )}
        {status === "error" && (
          <div className="text-center">
            <XCircle className="mx-auto h-12 w-12 text-destructive" />
            <h2 className="mt-4 font-display text-2xl font-bold">
              {t("auth.emailVerifyFailedTitle")}
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">{tx(error)}</p>
            <Button asChild variant="outline" size="lg" className="mt-6 w-full rounded-full">
              <Link to="/auth">{t("auth.backToLogin")}</Link>
            </Button>
          </div>
        )}
      </AuthCard>
    </AuthShell>
  );
}
