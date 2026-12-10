import { Check, Globe, Loader2 } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import { LANGUAGES, languageName, type Language } from "@/i18n/languages";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** Navbar language menu. One selector, one saved preference: the same choice drives every page. */
export function LanguageMenu({ className }: { className?: string }) {
  const { lang, setLanguage, t, saving } = useI18n();
  const current = languageName(lang);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`${t("common.chooseLanguage")} — ${t("common.currentLanguage", { language: current })}`}
          className={cn(
            "inline-flex h-10 items-center gap-1.5 rounded-full px-2.5 text-sm font-semibold text-foreground transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            className,
          )}
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Globe className="h-4 w-4" />}
          <span className="hidden sm:inline">{current}</span>
          <span className="sm:hidden" aria-hidden>
            {LANGUAGES.find((l) => l.code === lang)?.short}
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuLabel>{t("common.language")}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={lang} onValueChange={(v) => void setLanguage(v as Language)}>
          {LANGUAGES.map((l) => (
            <DropdownMenuRadioItem key={l.code} value={l.code} lang={l.htmlLang} className="py-2">
              {l.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Settings card used in Profile → Settings, Merchant → Account settings and Admin → Settings. */
export function LanguageSettings() {
  const { lang, setLanguage, t, saving } = useI18n();
  return (
    <section
      className="rounded-2xl border bg-card p-6 shadow-card"
      aria-labelledby="language-heading"
    >
      <h2 id="language-heading" className="flex items-center gap-2 font-semibold">
        <Globe className="h-4 w-4 text-primary" />
        {t("common.language")}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">{t("common.languageHint")}</p>
      <div
        role="radiogroup"
        aria-labelledby="language-heading"
        className="mt-4 grid gap-2 sm:grid-cols-3"
      >
        {LANGUAGES.map((l) => {
          const active = l.code === lang;
          return (
            <button
              key={l.code}
              type="button"
              role="radio"
              aria-checked={active}
              lang={l.htmlLang}
              disabled={saving}
              onClick={() => {
                if (!active) void setLanguage(l.code);
              }}
              className={cn(
                "flex min-h-12 items-center justify-between gap-2 rounded-xl border px-4 py-3 text-left text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70",
                active ? "border-primary bg-primary-soft text-foreground" : "hover:bg-muted",
              )}
            >
              <span>{l.name}</span>
              {active &&
                (saving ? (
                  <Loader2 className="h-4 w-4 animate-spin text-primary" />
                ) : (
                  <Check className="h-4 w-4 text-primary" />
                ))}
            </button>
          );
        })}
      </div>
    </section>
  );
}
