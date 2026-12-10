/** Safe LocalStorage wrapper: never throws, validates parsed JSON. */
const PREFIX = "storeifly:";

export const storage = {
  get<T>(key: string, fallback: T, validate?: (v: unknown) => v is T): T {
    if (typeof window === "undefined") return fallback;
    try {
      const raw = window.localStorage.getItem(PREFIX + key);
      if (raw === null) return fallback;
      const parsed: unknown = JSON.parse(raw);
      if (validate && !validate(parsed)) return fallback;
      return parsed as T;
    } catch {
      return fallback;
    }
  },
  has(key: string): boolean {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem(PREFIX + key) !== null;
    } catch {
      return false;
    }
  },
  set<T>(key: string, value: T): boolean {
    if (typeof window === "undefined") return false;
    try {
      window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  },
  remove(key: string) {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.removeItem(PREFIX + key);
    } catch {
      /* ignore */
    }
  },
};

export const isArray = (v: unknown): v is unknown[] => Array.isArray(v);
