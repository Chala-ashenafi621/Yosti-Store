import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Headphones, Moon, ShieldCheck, Sun, Truck } from "lucide-react";
import { BrandMark, Wordmark } from "@/components/brand/BrandMark";
import { useTheme } from "@/context/ThemeContext";
import { useI18n } from "@/i18n/I18nProvider";
import { LanguageMenu } from "@/components/common/LanguageSelector";
import { Button } from "@/components/ui/button";
import hero from "@/assets/hero.jpg";

/** Full-screen frame shared by the sign-in, sign-up and password pages. */
export function AuthShell({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const { t } = useI18n();
  return (
    <div className="relative min-h-screen overflow-hidden bg-background">
      <div className="pointer-events-none absolute inset-0 bg-auth" aria-hidden />
      <header className="relative z-10 flex items-center justify-between gap-2 px-4 py-5 sm:px-10">
        <Link to="/auth" className="flex items-center gap-2.5">
          <BrandMark animated />
          <Wordmark />
        </Link>
        <div className="flex items-center gap-1">
          <LanguageMenu />
          <Button
            size="icon"
            variant="ghost"
            className="rounded-full"
            aria-label={theme.dark ? t("common.switchToLight") : t("common.switchToDark")}
            title={theme.dark ? t("common.switchToLight") : t("common.switchToDark")}
            onClick={theme.toggle}
          >
            {theme.dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </Button>
        </div>
      </header>

      <div className="relative z-10 mx-auto grid max-w-6xl items-center gap-10 px-5 pb-14 pt-2 sm:px-10 lg:min-h-[calc(100vh-88px)] lg:grid-cols-[1.1fr_1fr] lg:gap-16">
        <section className="hidden lg:block">
          <p className="inline-flex items-center gap-2 rounded-full border bg-card/60 px-3 py-1 text-xs font-semibold text-primary backdrop-blur">
            <Headphones className="h-3.5 w-3.5" /> {t("auth.heroBadge")}
          </p>
          <h1 className="mt-6 font-display text-5xl font-extrabold leading-[1.05] xl:text-6xl">
            {t("auth.heroTitle")} <span className="text-primary">{t("auth.heroTitleAccent")}</span>
          </h1>
          <p className="mt-5 max-w-md text-lg text-muted-foreground">{t("auth.heroText")}</p>
          <div className="relative mt-10 h-56 max-w-lg overflow-hidden rounded-3xl border shadow-lift">
            <img src={hero} alt={t("auth.heroImageAlt")} className="h-full w-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-background/90 via-background/20 to-transparent" />
            <div className="absolute bottom-4 left-4 right-4 flex flex-wrap gap-2 text-xs font-semibold">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-background/85 px-3 py-1.5 backdrop-blur">
                <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                {t("auth.verifiedStores")}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-background/85 px-3 py-1.5 backdrop-blur">
                <Truck className="h-3.5 w-3.5 text-primary" />
                {t("auth.deliveryEthiopia")}
              </span>
            </div>
          </div>
        </section>
        <section className="w-full animate-in fade-in slide-in-from-bottom-3 duration-500">
          {children}
        </section>
      </div>
    </div>
  );
}

export function AuthCard({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-md rounded-3xl border bg-card/90 p-6 shadow-lift backdrop-blur sm:p-8">
      {children}
    </div>
  );
}
