import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/context/AuthContext";
import {
  DEFAULT_LANGUAGE,
  LANGUAGES,
  SESSION_LANGUAGE_KEY,
  VISITOR_LANGUAGE_KEY,
  isLanguage,
  type Language,
} from "./languages";
import { translate, translateText } from "./translate";
import type { TKey, TVars } from "./types";

interface I18nState {
  lang: Language;
  /** Switch language now; saved to the account when signed in, otherwise to this browser. */
  setLanguage: (lang: Language) => Promise<void>;
  saving: boolean;
  t: (key: TKey, vars?: TVars) => string;
  /** Translate an English message from validation rules or the server. */
  tx: (text: string | undefined, vars?: TVars) => string;
}
const Ctx = createContext<I18nState | null>(null);

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(key);
    else localStorage.setItem(key, v);
  } catch {
    /* storage blocked */
  }
};
const visitorChoice = (): Language | null => {
  const v = read(VISITOR_LANGUAGE_KEY);
  return isLanguage(v) ? v : null;
};

export function I18nProvider({ children }: { children: ReactNode }) {
  const { ready, user, refresh } = useAuth();
  const [lang, setLang] = useState<Language>(DEFAULT_LANGUAGE);
  const [saving, setSaving] = useState(false);
  const adopted = useRef<string | null>(null);

  // First paint in the browser: use the last signed-in choice or the visitor's own choice.
  useEffect(() => {
    const cached = read(SESSION_LANGUAGE_KEY);
    setLang(isLanguage(cached) ? cached : (visitorChoice() ?? DEFAULT_LANGUAGE));
  }, []);

  // Follow the account: each user has their own saved language; visitors use browser storage.
  useEffect(() => {
    if (!ready) return;
    if (!user) {
      adopted.current = null;
      write(SESSION_LANGUAGE_KEY, null);
      setLang(visitorChoice() ?? DEFAULT_LANGUAGE);
      return;
    }
    if (user.preferredLanguage) {
      write(SESSION_LANGUAGE_KEY, user.preferredLanguage);
      setLang(user.preferredLanguage);
      return;
    }
    // Never chosen yet: keep what they picked before signing in (English if nothing).
    const picked = visitorChoice();
    setLang(picked ?? DEFAULT_LANGUAGE);
    if (picked && adopted.current !== user.id) {
      adopted.current = user.id;
      write(SESSION_LANGUAGE_KEY, picked);
      void supabase
        .from("profiles")
        .update({ preferred_language: picked })
        .eq("id", user.id)
        .then(({ error }) => {
          if (!error) void refresh();
        });
    }
  }, [ready, user?.id, user?.preferredLanguage]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    document.documentElement.lang = LANGUAGES.find((l) => l.code === lang)?.htmlLang ?? "en";
  }, [lang]);

  const setLanguage = useCallback(
    async (next: Language) => {
      setLang(next);
      if (!user) {
        write(VISITOR_LANGUAGE_KEY, next);
        return;
      }
      write(SESSION_LANGUAGE_KEY, next);
      setSaving(true);
      const { error } = await supabase
        .from("profiles")
        .update({ preferred_language: next })
        .eq("id", user.id);
      setSaving(false);
      if (error) {
        toast.error(translate(next, "common.languageSaveFailed"));
        return;
      }
      await refresh();
      toast.success(translate(next, "common.languageSaved"));
    },
    [user, refresh],
  );

  const value = useMemo<I18nState>(
    () => ({
      lang,
      saving,
      setLanguage,
      t: (key, vars) => translate(lang, key, vars),
      tx: (text, vars) => translateText(lang, text, vars),
    }),
    [lang, saving, setLanguage],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// Used only when something renders outside the provider (e.g. the root error screen): plain English.
const fallback: I18nState = {
  lang: DEFAULT_LANGUAGE,
  saving: false,
  setLanguage: async () => {},
  t: (key, vars) => translate(DEFAULT_LANGUAGE, key, vars),
  tx: (text, vars) => translateText(DEFAULT_LANGUAGE, text, vars),
};
export function useI18n() {
  return useContext(Ctx) ?? fallback;
}
