import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, CheckCircle2, Eye, EyeOff, Loader2, ShoppingBag, Store } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import { homeFor } from "@/services/accountService";
import type { SessionUser } from "@/types/user";
import { registrationSchema, loginSchema, safeDestination } from "@/services/authRules";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useI18n } from "@/i18n/I18nProvider";
import { AuthCard, AuthShell } from "./AuthShell";

type Mode = "login" | "register";

function PasswordInput({
  id,
  value,
  onChange,
  autoComplete,
  invalid,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
  invalid?: boolean;
}) {
  const [show, setShow] = useState(false);
  const { t } = useI18n();
  return (
    <div className="relative">
      <Input
        id={id}
        type={show ? "text" : "password"}
        autoComplete={autoComplete}
        maxLength={128}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={invalid}
        className="h-11 pr-10"
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
        aria-label={show ? t("auth.hidePassword") : t("auth.showPassword")}
      >
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

export function AuthScreen({
  initialMode,
  redirect,
  initialRole = "customer",
}: {
  initialMode: Mode;
  redirect?: string;
  initialRole?: "customer" | "merchant";
}) {
  const auth = useAuth();
  const { t, tx } = useI18n();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [role, setRole] = useState<"customer" | "merchant">(initialRole);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [registered, setRegistered] = useState<SessionUser | null>(null);
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(false);
  const [pendingLink, setPendingLink] = useState<{ email: string; idToken: string } | null>(null);
  const [linkPassword, setLinkPassword] = useState("");

  const destination = (u: SessionUser | null | undefined) =>
    safeDestination(redirect) ?? homeFor(u?.role);

  // Already signed in (and not looking at the success card)? Go straight in.
  useEffect(() => {
    if (auth.ready && auth.user && !busy && !registered)
      void navigate({ to: destination(auth.user), replace: true });
  }, [auth.ready, auth.user, busy, registered]); // eslint-disable-line react-hooks/exhaustive-deps

  const switchMode = (m: Mode) => {
    setMode(m);
    setPendingLink(null);
    setLinkPassword("");
    setErrors({});
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const data = { name, email, password, confirmPassword, role };
    const parsed =
      mode === "register" ? registrationSchema.safeParse(data) : loginSchema.safeParse(data);
    if (!parsed.success) {
      setErrors(
        Object.fromEntries(
          parsed.error.issues.map((i) => [String(i.path[0] ?? "form"), i.message]),
        ),
      );
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      if (mode === "login") {
        const r = await auth.login(email, password);
        if (!r.ok) return setErrors({ form: r.error ?? "Please try again." });
        toast.success(
          r.user?.name
            ? t("auth.welcomeToast", { name: r.user.name })
            : t("auth.welcomeToastNoName"),
        );
        await navigate({ to: destination(r.user), replace: true });
      } else {
        const r = await auth.register(data);
        if (!r.ok) return setErrors({ form: r.error ?? "Please try again." });
        setPassword("");
        setConfirm("");
        setAwaitingConfirmation(!!r.needsConfirmation);
        setRegistered(r.user ?? { id: "", name, email, role, createdAt: "" });
        toast.success(r.needsConfirmation ? t("auth.checkEmailToast") : t("auth.registeredToast"));
      }
    } catch (error) {
      setErrors({
        form: error instanceof Error ? error.message : "Could not connect. Please try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  if (registered && awaitingConfirmation) {
    return (
      <AuthShell>
        <AuthCard>
          <div className="text-center animate-in fade-in zoom-in-95 duration-500">
            <CheckCircle2 className="mx-auto h-14 w-14 text-primary" />
            <h2 className="mt-4 font-display text-2xl font-bold">{t("auth.confirmTitle")}</h2>
            <p className="mt-2 break-words text-muted-foreground">
              {t("auth.confirmText", { email: registered.email })}
            </p>
            <p className="mt-3 text-xs text-muted-foreground">{t("auth.spamHint")}</p>
            <Button
              size="lg"
              variant="outline"
              className="mt-6 w-full rounded-full"
              onClick={() => {
                setRegistered(null);
                setAwaitingConfirmation(false);
                switchMode("login");
              }}
            >
              {t("auth.backToLogin")}
            </Button>
          </div>
        </AuthCard>
      </AuthShell>
    );
  }

  if (registered) {
    return (
      <AuthShell>
        <AuthCard>
          <div className="text-center animate-in fade-in zoom-in-95 duration-500">
            <CheckCircle2 className="mx-auto h-14 w-14 text-primary" />
            <h2 className="mt-4 font-display text-2xl font-bold">{t("auth.successTitle")}</h2>
            <p className="mt-2 break-words text-muted-foreground">
              {t("auth.successText", {
                name: registered.name || t("auth.friend"),
                email: registered.email,
              })}
            </p>
            {registered.role === "merchant" && (
              <p className="mt-4 rounded-xl bg-accent p-3 text-sm text-accent-foreground">
                {t("auth.merchantPendingNote")}
              </p>
            )}
            <Button
              size="lg"
              className="mt-6 w-full rounded-full"
              onClick={() =>
                void navigate({
                  to: registered.id ? destination(registered) : "/auth",
                  replace: true,
                })
              }
            >
              {registered.role === "merchant" ? t("auth.goToStore") : t("auth.startShopping")}{" "}
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        </AuthCard>
      </AuthShell>
    );
  }

  if (pendingLink) {
    return (
      <AuthShell>
        <AuthCard>
          <div className="animate-in fade-in slide-in-from-bottom-2 duration-300">
            <h2 className="font-display text-2xl font-bold">{t("auth.linkGoogleTitle")}</h2>
            <p className="mt-2 break-words text-sm text-muted-foreground">
              {t("auth.linkGoogleDesc", { email: pendingLink.email })}
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!linkPassword) {
                  setErrors({ form: "Enter your password." });
                  return;
                }
                setErrors({});
                setBusy(true);
                try {
                  const r = await auth.linkGoogleWithPassword(
                    pendingLink.email,
                    linkPassword,
                    pendingLink.idToken,
                  );
                  if (!r.ok) {
                    setErrors({ form: r.error ?? "Could not link Google Sign-In." });
                    return;
                  }
                  setPendingLink(null);
                  setLinkPassword("");
                  toast.success(t("auth.linkGoogleSuccess"));
                  await navigate({ to: destination(r.user), replace: true });
                } finally {
                  setBusy(false);
                }
              }}
              noValidate
              className="mt-6 space-y-4"
            >
              <div className="space-y-1.5">
                <Label htmlFor="link-email">{t("auth.email")}</Label>
                <Input id="link-email" value={pendingLink.email} disabled className="h-11" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="link-password">{t("auth.password")}</Label>
                <PasswordInput
                  id="link-password"
                  value={linkPassword}
                  onChange={setLinkPassword}
                  autoComplete="current-password"
                  invalid={!!errors.form}
                />
              </div>
              {errors.form && (
                <p
                  role="alert"
                  className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive"
                >
                  {tx(errors.form)}
                </p>
              )}
              <Button type="submit" size="lg" className="h-11 w-full rounded-full" disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                {t("auth.linkGoogleAction")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="h-11 w-full rounded-full"
                disabled={busy}
                onClick={() => {
                  setPendingLink(null);
                  setLinkPassword("");
                  setErrors({});
                }}
              >
                {t("auth.cancel")}
              </Button>
            </form>
          </div>
        </AuthCard>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <AuthCard>
        <div
          className="grid grid-cols-2 rounded-full bg-secondary p-1 text-sm font-semibold"
          role="tablist"
          aria-label={t("auth.tabsLabel")}
        >
          {(["login", "register"] as const).map((m) => (
            <button
              key={m}
              role="tab"
              aria-selected={mode === m}
              type="button"
              onClick={() => switchMode(m)}
              className={cn(
                "rounded-full py-2.5 transition-all duration-300",
                mode === m
                  ? "bg-primary text-primary-foreground shadow"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {m === "login" ? t("auth.logIn") : t("auth.createAccount")}
            </button>
          ))}
        </div>

        <div key={mode} className="animate-in fade-in slide-in-from-bottom-2 duration-300">
          <h2 className="mt-7 font-display text-3xl font-bold">
            {mode === "login" ? t("auth.welcomeBack") : t("auth.joinStoreifly")}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {mode === "login" ? t("auth.loginSub") : t("auth.registerSub")}
          </p>

          <form onSubmit={submit} noValidate className="mt-6 space-y-4">
            {mode === "register" && (
              <div className="space-y-1.5">
                <Label htmlFor="name">{t("auth.fullName")}</Label>
                <Input
                  id="name"
                  autoComplete="name"
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  aria-invalid={!!errors.name}
                  className="h-11"
                />
                {errors.name && <p className="text-xs text-destructive">{tx(errors.name)}</p>}
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="email">{t("auth.email")}</Label>
              <Input
                id="email"
                type="email"
                placeholder="example@gmail.com"
                autoComplete="email"
                maxLength={255}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={!!errors.email}
                className="h-11"
              />
              {errors.email && <p className="text-xs text-destructive">{tx(errors.email)}</p>}
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">{t("auth.password")}</Label>
                {mode === "login" && (
                  <Link
                    to="/forgot-password"
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    {t("auth.forgotPassword")}
                  </Link>
                )}
              </div>
              <PasswordInput
                id="password"
                value={password}
                onChange={setPassword}
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                invalid={!!errors.password}
              />
              {mode === "register" && !errors.password && (
                <p className="text-xs text-muted-foreground">{t("auth.passwordRules")}</p>
              )}
              {errors.password && <p className="text-xs text-destructive">{tx(errors.password)}</p>}
            </div>
            {mode === "register" && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="confirmPassword">{t("auth.confirmPassword")}</Label>
                  <PasswordInput
                    id="confirmPassword"
                    value={confirmPassword}
                    onChange={setConfirm}
                    autoComplete="new-password"
                    invalid={!!errors.confirmPassword}
                  />
                  {errors.confirmPassword && (
                    <p className="text-xs text-destructive">{tx(errors.confirmPassword)}</p>
                  )}
                </div>
                <fieldset>
                  <legend className="mb-2 text-sm font-medium">{t("auth.iWantTo")}</legend>
                  <div className="grid grid-cols-2 gap-3">
                    {(
                      [
                        ["customer", t("auth.shopOption"), t("auth.customerAccount"), ShoppingBag],
                        ["merchant", t("auth.sellOption"), t("auth.merchantAccount"), Store],
                      ] as const
                    ).map(([r, label, sub, Icon]) => (
                      <label
                        key={r}
                        className={cn(
                          "flex cursor-pointer items-center gap-2 rounded-xl border p-3 text-sm transition",
                          role === r ? "border-primary bg-primary-soft" : "hover:bg-muted",
                        )}
                      >
                        <input
                          type="radio"
                          name="role"
                          value={r}
                          checked={role === r}
                          onChange={() => setRole(r)}
                          className="sr-only"
                        />
                        <Icon
                          className={cn(
                            "h-4 w-4",
                            role === r ? "text-primary" : "text-muted-foreground",
                          )}
                        />
                        <span className="min-w-0">
                          <span className="font-semibold">{label}</span>
                          <span className="block text-xs text-muted-foreground">{sub}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                  {role === "merchant" && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      {t("auth.merchantReviewNote")}
                    </p>
                  )}
                </fieldset>
              </>
            )}
            {errors.form && (
              <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">
                {tx(errors.form)}
              </p>
            )}
            <Button
              type="submit"
              size="lg"
              className="h-12 w-full rounded-full text-base"
              disabled={busy}
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowRight className="h-4 w-4" />
              )}
              {mode === "register" ? t("auth.createAccount") : t("auth.logIn")}
            </Button>
          </form>

          <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            <span>{t("auth.orContinueWith")}</span>
            <span className="h-px flex-1 bg-border" />
          </div>

          <Button
            type="button"
            variant="outline"
            size="lg"
            className="h-11 w-full rounded-full"
            disabled={busy}
            onClick={async () => {
              setErrors({});
              setBusy(true);
              try {
                const r = await auth.loginWithGoogle();
                if (!r.ok) {
                  if (r.code === "ACCOUNT_LINK_REQUIRED" && r.pendingGoogleToken) {
                    setPendingLink({
                      email: r.googleEmail ?? email.trim().toLowerCase(),
                      idToken: r.pendingGoogleToken,
                    });
                    setLinkPassword("");
                    setErrors({});
                    return;
                  }
                  setErrors({ form: r.error ?? "Could not sign in with Google." });
                  return;
                }
                toast.success(
                  r.user?.name
                    ? t("auth.welcomeToast", { name: r.user.name })
                    : t("auth.welcomeToastNoName"),
                );
                await navigate({ to: destination(r.user), replace: true });
              } finally {
                setBusy(false);
              }
            }}
          >
            <svg className="mr-2 h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.3 14.7 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12Z"
              />
            </svg>
            {t("auth.continueWithGoogle")}
          </Button>

          <p className="mt-6 text-center text-sm text-muted-foreground">
            {mode === "login" ? t("auth.newHere") : t("auth.haveAccount")}{" "}
            <button
              type="button"
              className="font-semibold text-primary hover:underline"
              onClick={() => switchMode(mode === "login" ? "register" : "login")}
            >
              {mode === "login" ? t("auth.createAnAccount") : t("auth.logIn")}
            </button>
          </p>
        </div>
      </AuthCard>
    </AuthShell>
  );
}
