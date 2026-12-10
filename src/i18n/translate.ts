import { en } from "./locales/en";
import { am } from "./locales/am";
import { om } from "./locales/om";
import type { Language } from "./languages";
import type { TKey, TVars, Translation } from "./types";

export const dictionaries: Record<Language, Translation> = { en, am, om };

const interpolate = (text: string, vars?: TVars) =>
  vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text;

function lookup(dict: Translation, key: string): string | undefined {
  const dot = key.indexOf(".");
  const ns = dict[key.slice(0, dot) as keyof Translation] as Record<string, string> | undefined;
  return ns?.[key.slice(dot + 1)];
}

/** Translate a key; falls back to English, then to the key itself. */
export function translate(lang: Language, key: TKey, vars?: TVars): string {
  return interpolate(lookup(dictionaries[lang], key) ?? lookup(en, key) ?? key, vars);
}

let reverse: Map<string, TKey> | null = null;
let templates: { re: RegExp; key: TKey; names: string[] }[] = [];
const escapeRe = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function buildIndex() {
  reverse = new Map();
  templates = [];
  for (const [ns, entries] of Object.entries(en)) {
    for (const [k, v] of Object.entries(entries as Record<string, string>)) {
      const key = `${ns}.${k}` as TKey;
      if (!reverse.has(v)) reverse.set(v, key);
      const names = [...v.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? "");
      if (names.length) {
        const pattern = v
          .split(/\{\w+\}/)
          .map(escapeRe)
          .join("(.+?)");
        templates.push({ re: new RegExp(`^${pattern}$`), key, names });
      }
    }
  }
}

/** Translate an English sentence produced elsewhere (validation rules, server replies), including ones with {placeholders}. Unknown text is returned as-is. */
export function translateText(lang: Language, text: string | undefined, vars?: TVars): string {
  if (!text) return "";
  if (!reverse) buildIndex();
  const key = reverse!.get(text);
  if (key) return translate(lang, key, vars);
  for (const t of templates) {
    const m = t.re.exec(text);
    if (m)
      return translate(lang, t.key, Object.fromEntries(t.names.map((n, i) => [n, m[i + 1] ?? ""])));
  }
  return text;
}
