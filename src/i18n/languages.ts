export const LANGUAGES = [
  { code: "en", name: "English", short: "EN", htmlLang: "en" },
  { code: "am", name: "አማርኛ", short: "አማ", htmlLang: "am" },
  { code: "om", name: "Afaan Oromoo", short: "Oromoo", htmlLang: "om" },
] as const;

export type Language = (typeof LANGUAGES)[number]["code"];
export const DEFAULT_LANGUAGE: Language = "en";
/** Visitors (not signed in) keep their own choice under this key. */
export const VISITOR_LANGUAGE_KEY = "storeifly-lang";
/** Copy of the signed-in user's saved choice, so a reload shows it before the account loads. Cleared on log out. */
export const SESSION_LANGUAGE_KEY = "storeifly-lang-session";

export const isLanguage = (v: unknown): v is Language =>
  typeof v === "string" && LANGUAGES.some((l) => l.code === v);
export const languageName = (code: Language) =>
  LANGUAGES.find((l) => l.code === code)?.name ?? code;
