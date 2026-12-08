import { createContext, useContext, useEffect, useState } from "react";
import Icon from "../components/Icons";
import { t } from "./i18n";

// Light or dark theme, remembered on this device. Dark is the default.
const KEY = "jatrify:theme";
const read = () => { try { return localStorage.getItem(KEY) === "light" ? "light" : "dark"; } catch { return "dark"; } };
let current = read();
const apply = (th) => { if (typeof document !== "undefined") document.documentElement.dataset.theme = th; };
apply(current);
export const getTheme = () => current;

const Ctx = createContext({ theme: "dark", setTheme: () => {} });
export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(current);
  useEffect(() => { apply(theme); current = theme; try { localStorage.setItem(KEY, theme); } catch { /* private mode */ } }, [theme]);
  return <Ctx.Provider value={{ theme, setTheme: setThemeState }}>{children}</Ctx.Provider>;
}
export const useTheme = () => useContext(Ctx);

export function ThemeSwitch({ className = "icon-btn theme-btn" }) {
  const { theme, setTheme } = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button type="button" className={className} onClick={() => setTheme(next)} aria-label={next === "light" ? t("Switch to light mode") : t("Switch to dark mode")} title={next === "light" ? t("Light mode") : t("Dark mode")}>
      <Icon name={theme === "dark" ? "sun" : "moon"} size={18} />
    </button>
  );
}
