import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export const THEME_KEY = "storeifly-theme";
/** Runs before first paint so the saved theme shows immediately (dark by default). */
export const themeBootScript = `(function(){try{var t=localStorage.getItem('${THEME_KEY}');var d=t?t==='dark':true;var e=document.documentElement;e.classList.toggle('dark',d);e.style.colorScheme=d?'dark':'light';}catch(_){document.documentElement.classList.add('dark');}})();`;

const ThemeContext = createContext({ dark: true, toggle: () => {} });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [dark, setDark] = useState(true);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      setDark(saved ? saved === "dark" : true);
    } catch {
      /* storage blocked: keep default */
    }
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    const el = document.documentElement;
    el.classList.toggle("dark", dark);
    el.style.colorScheme = dark ? "dark" : "light";
    try {
      localStorage.setItem(THEME_KEY, dark ? "dark" : "light");
    } catch {
      /* ignore */
    }
  }, [dark, ready]);
  return (
    <ThemeContext.Provider value={{ dark, toggle: () => setDark((v) => !v) }}>
      {children}
    </ThemeContext.Provider>
  );
}
export const useTheme = () => useContext(ThemeContext);
