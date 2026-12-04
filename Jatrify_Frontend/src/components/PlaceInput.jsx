import { useEffect, useMemo, useRef, useState } from "react";
import Icon from "./Icons";
import { currentPosition, describePoint, inDhaka, localMatches, samePlace, searchPlaces } from "../lib/geo";
import { t } from "../lib/i18n";

const savedIcon = (label = "") => (/^home$/i.test(label) ? "home" : /^work|office$/i.test(label) ? "briefcase" : "star");

/**
 * Search box for any address in Dhaka.
 * value / onChange: a place { name, area, lat, lng } or null
 * saved: the rider's saved places (shown first), locate: offer "Use current location"
 */
export default function PlaceInput({ value, onChange, placeholder, kind = "from", exclude, autoFocus, saved = [], recent = [], locate = false, onRemove, label }) {
  const [query, setQuery] = useState(value ? value.name : "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [remote, setRemote] = useState({ q: "", list: [], loading: false, failed: false });
  const [locating, setLocating] = useState(false);
  const [note, setNote] = useState("");
  const wrap = useRef(null);
  const input = useRef(null);

  // Show the chosen place's name; while typing, value is cleared but the text stays.
  useEffect(() => {
    if (value) setQuery(value.name);
    else if (document.activeElement !== input.current) setQuery("");
  }, [value]);
  useEffect(() => {
    const close = (e) => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const typed = query.trim();
  const searching = typed.length >= 2 && !(value && typed === value.name);

  // Ask the address search service after a short pause in typing
  useEffect(() => {
    if (!searching) return undefined;
    const ctrl = new AbortController();
    setRemote((r) => ({ ...r, loading: true }));
    const t = setTimeout(() => {
      searchPlaces(typed, ctrl.signal)
        .then((list) => setRemote({ q: typed, list, loading: false, failed: false }))
        .catch((e) => { if (e.name !== "AbortError") setRemote({ q: typed, list: [], loading: false, failed: true }); });
    }, 350);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [typed, searching]);

  const items = useMemo(() => {
    const out = [];
    const notExcluded = (p) => !exclude || !samePlace(p, exclude);
    if (!searching) {
      if (locate) out.push({ special: "locate" });
      saved.filter(notExcluded).forEach((p) => out.push({ place: p, icon: savedIcon(p.label), title: t(p.label), sub: p.name }));
      recent.filter((p) => notExcluded(p) && !saved.some((s) => samePlace(s, p))).slice(0, 3)
        .forEach((p) => out.push({ place: p, icon: "clock", title: p.name, sub: p.area ? `${t("Recent")} · ${p.area}` : t("Recent") }));
      localMatches("", 6).filter(notExcluded).forEach((p) => out.push({ place: p, icon: "pin", title: p.name, sub: `${p.area}, ${t("Dhaka")}` }));
      return out;
    }
    const s = typed.toLowerCase();
    saved.filter((p) => notExcluded(p) && (p.label.toLowerCase().includes(s) || p.name.toLowerCase().includes(s)))
      .forEach((p) => out.push({ place: p, icon: savedIcon(p.label), title: t(p.label), sub: p.name }));
    const local = localMatches(typed, 4).filter(notExcluded);
    local.forEach((p) => out.push({ place: p, icon: "pin", title: p.name, sub: `${p.area}, ${t("Dhaka")}` }));
    if (remote.q === typed) {
      remote.list.filter((p) => notExcluded(p) && !local.some((l) => l.name.toLowerCase() === p.name.toLowerCase()))
        .forEach((p) => out.push({ place: p, icon: "search", title: p.name, sub: p.area }));
    }
    return out;
  }, [searching, typed, saved, recent, exclude, locate, remote]);

  const choose = (p) => { onChange(p); setQuery(p.name); setOpen(false); setNote(""); };

  const useLocation = async () => {
    setLocating(true); setNote("");
    try {
      const pos = await currentPosition();
      if (!inDhaka(pos)) throw new Error(t("You seem to be outside Dhaka. Search for a pickup point instead."));
      choose(await describePoint(pos.lat, pos.lng));
    } catch (err) { setNote(err.message); }
    setLocating(false);
  };

  const pick = (it) => (it.special === "locate" ? useLocation() : choose(it.place));

  const onKey = (e) => {
    if (!open && (e.key === "ArrowDown" || e.key === "Enter")) { setOpen(true); return; }
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
    if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    if (e.key === "Enter" && items[active]) { e.preventDefault(); pick(items[active]); }
    if (e.key === "Escape") setOpen(false);
  };

  return (
    <div className="place" ref={wrap}>
      <div className="box">
        <span className={`pin ${kind}`}>{kind === "stop" && label}</span>
        <input ref={input} value={locating ? t("Finding you…") : query} placeholder={placeholder} autoFocus={autoFocus} aria-label={placeholder}
          onFocus={(e) => { setOpen(true); e.target.select(); }}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(0); if (value) onChange(null); }}
          onKeyDown={onKey} role="combobox" aria-expanded={open} />
        {onRemove ? (
          <button className="clear" type="button" aria-label={t("Remove stop")} onClick={onRemove}><Icon name="close" /></button>
        ) : query && (
          <button className="clear" type="button" aria-label={t("Clear")} onClick={() => { setQuery(""); onChange(null); setOpen(true); input.current?.focus(); }}>
            <Icon name="close" />
          </button>
        )}
      </div>
      {note && <div className="tiny" style={{ color: "var(--amber)", padding: "6px 4px 0" }}>{note}</div>}
      {open && !locating && (
        <div className="place-list" role="listbox">
          {items.map((it, i) => (
            <div key={it.special || `${it.title}-${it.place.lat}-${i}`} role="option" aria-selected={i === active} className={`place-item ${i === active ? "active" : ""}`}
              onMouseDown={(e) => { e.preventDefault(); pick(it); }} onMouseEnter={() => setActive(i)}>
              {it.special === "locate" ? (
                <>
                  <span className="pi gold"><Icon name="locate" /></span>
                  <div className="grow"><div className="bold">{t("Use current location")}</div><div className="tiny muted">{t("Pick up where you are now")}</div></div>
                </>
              ) : (
                <>
                  <span className={`pi ${it.icon !== "pin" && it.icon !== "search" ? "gold" : ""}`}><Icon name={it.icon} /></span>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="bold ellipsis">{it.title}</div>
                    <div className="tiny muted ellipsis">{it.sub}</div>
                  </div>
                </>
              )}
            </div>
          ))}
          {searching && remote.loading && <div className="tiny muted row" style={{ padding: "10px 12px", gap: 8 }}><span className="spinner sm" />{t("Searching Dhaka…")}</div>}
          {searching && !remote.loading && remote.failed && <div className="tiny muted" style={{ padding: "10px 12px" }}>{t("Address search is unavailable right now. Pick a popular place instead.")}</div>}
          {searching && !remote.loading && !remote.failed && remote.q === typed && items.length === 0 && (
            <div className="small muted" style={{ padding: 12 }}>{t("No places found in Dhaka for “{q}”.", { q: typed })}</div>
          )}
          {!searching && <div className="tiny muted" style={{ padding: "8px 12px" }}>{t("Type any address, landmark or area in Dhaka")}</div>}
        </div>
      )}
    </div>
  );
}
