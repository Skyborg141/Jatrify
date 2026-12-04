import { getLang, num, t } from "./i18n";

export const taka = (n) => "৳" + num(Math.round(Number(n) || 0).toLocaleString("en-IN"));

export function timeAgo(iso) {
  if (!iso) return "";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return t("just now");
  const m = Math.round(s / 60);
  if (m < 60) return t("{n} min ago", { n: m });
  const h = Math.round(m / 60);
  if (h < 24) return t("{n} hr ago", { n: h });
  const d = Math.round(h / 24);
  if (d < 30) return d === 1 ? t("1 day ago") : t("{n} days ago", { n: d });
  return new Date(iso).toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" });
}

export const locale = () => (getLang() === "bn" ? "bn-BD" : "en-GB");
export const dateTime = (iso) =>
  iso ? new Date(iso).toLocaleString(locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";

export const minutesSince = (iso) => (iso ? (Date.now() - new Date(iso).getTime()) / 60000 : 0);

export const initials = (name = "") =>
  name.trim().split(/\s+/).slice(0, 2).map((w) => w[0] || "").join("").toUpperCase() || "?";

export const roleLabel = (role) => t({ rider: "Rider", driver: "Driver", owner: "Fleet owner", admin: "Admin" }[role] || role);

// "3 trips" / "৩টি ট্রিপ"
export const plural = (n, word) => (getLang() === "bn" ? `${num(n)} ${t(word)}` : `${n} ${word}${n === 1 ? "" : "s"}`);
