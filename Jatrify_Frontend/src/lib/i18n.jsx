// English / বাংলা. Text is written in English in the code and looked up in bn.js.
// t("Arriving in {n} min", { n: 4 }) fills in {placeholders}. Missing words fall back to English.
import { createContext, useContext, useState } from "react";
import bn from "./bn";

const KEY = "jatrify:lang";
let current = (() => { try { return localStorage.getItem(KEY) === "bn" ? "bn" : "en"; } catch { return "en"; } })();
if (typeof document !== "undefined") document.documentElement.lang = current;

export const getLang = () => current;

export function t(text, vars) {
  let s = current === "bn" && bn[text] ? bn[text] : text;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? (current === "bn" && typeof vars[k] === "number" ? toBnDigits(vars[k]) : vars[k]) : m));
  return s;
}

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";
export const toBnDigits = (v) => String(v).replace(/\d/g, (d) => BN_DIGITS[d]);
// Numbers in the current language's digits
export const num = (v) => (current === "bn" ? toBnDigits(v) : String(v));

const LangCtx = createContext({ lang: current, setLang: () => {} });
export const useLang = () => useContext(LangCtx);

export function LangProvider({ children }) {
  const [lang, setLangState] = useState(current);
  const setLang = (l) => {
    current = l === "bn" ? "bn" : "en";
    try { localStorage.setItem(KEY, current); } catch { /* private mode */ }
    document.documentElement.lang = current;
    setLangState(current);
  };
  return <LangCtx.Provider value={{ lang, setLang }}>{children}</LangCtx.Provider>;
}

// Small EN | বাং switch
export function LangSwitch({ className = "" }) {
  const { lang, setLang } = useLang();
  return (
    <div className={`lang-switch ${className}`} role="group" aria-label="Language">
      <button type="button" className={lang === "en" ? "on" : ""} onClick={() => setLang("en")} aria-pressed={lang === "en"}>EN</button>
      <button type="button" className={lang === "bn" ? "on" : ""} onClick={() => setLang("bn")} aria-pressed={lang === "bn"} lang="bn">বাং</button>
    </div>
  );
}
