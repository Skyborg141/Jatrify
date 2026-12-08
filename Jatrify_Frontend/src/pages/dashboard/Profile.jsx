import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import Icon from "../../components/Icons";
import { Avatar, FormError, Spinner, useToast } from "../../components/ui";
import { useAuth } from "../../auth/AuthProvider";
import { dateTime, roleLabel, taka } from "../../lib/format";
import { LangSwitch, t } from "../../lib/i18n";
import { ThemeSwitch } from "../../lib/theme";
import { api, enc } from "../../lib/api";
import { InstallCard, NotificationsCard } from "../../components/AccountBits";
import useTitle from "../../hooks/useTitle";
import PlaceInput from "../../components/PlaceInput";
import { PasswordInput } from "../Auth";
import { PageHead } from "./DashboardLayout";

// Invite friends: both sides get ৳50 credit
function ReferralCard() {
  const { user, profile, refreshProfile } = useAuth();
  const toast = useToast();
  const [code, setCode] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mine = profile.referralCode;
  const link = `${window.location.origin}/signup?ref=${mine}`;
  const share = async () => {
    const text = t("Join me on Jatrify and get ৳50 off your first rides. Use my code {code}: {link}", { code: mine, link });
    try {
      if (navigator.share) await navigator.share({ title: "Jatrify", text });
      else { await navigator.clipboard.writeText(text); toast.success(t("Copied"), t("Paste it to a friend.")); }
    } catch { /* share sheet closed */ }
  };
  return (
    <div className="card stack">
      <div className="row between"><b className="row" style={{ gap: 8 }}><Icon name="gift" size={18} style={{ color: "var(--gold)" }} />{t("Invite friends, get ৳50")}</b></div>
      <p className="small muted">{t("Your friend gets ৳50 credit when they sign up with your code. You get ৳50 after their first trip.")}</p>
      {mine && (
        <div className="row">
          <span className="ref-code mono grow">{mine}</span>
          <button className="btn btn-gold" onClick={share}><Icon name="share" size={16} />{t("Share")}</button>
        </div>
      )}
      {!profile.referredBy && (open ? (
        <form className="stack sm" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setError("");
          try { await api(`/users/${enc(user.email)}/referral`, { method: "PATCH", body: { code } }); await refreshProfile(); toast.success(t("Code applied"), t("৳50 credit added to your account.")); setOpen(false); }
          catch (err) { setError(err.message); }
          setBusy(false);
        }}>
          <div className="row">
            <input className="input mono grow" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder={t("Friend's code")} maxLength={10} aria-label={t("Friend's code")} />
            <button className="btn btn-outline" disabled={busy || code.length < 4}>{busy ? <Spinner /> : t("Apply")}</button>
          </div>
          <FormError error={error} />
        </form>
      ) : <button className="link-btn" style={{ alignSelf: "flex-start" }} onClick={() => setOpen(true)}>{t("Got a code from a friend?")}</button>)}
    </div>
  );
}

function GiftRedeem() {
  const { user, refreshProfile } = useAuth();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!open) return <button className="link-btn" style={{ alignSelf: "flex-start" }} onClick={() => setOpen(true)}><Icon name="gift" size={16} />{t("Redeem a gift card")}</button>;
  return (
    <form className="stack sm" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setError("");
      try { const r = await api("/gifts/redeem", { method: "POST", body: { email: user.email, code } }); await refreshProfile(); toast.success(t("{amount} added to your wallet", { amount: taka(r.amount) })); setOpen(false); setCode(""); }
      catch (err) { setError(err.message); }
      setBusy(false);
    }}>
      <div className="row">
        <input className="input mono grow" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder={t("GIFT-XXXX-XXXX")} aria-label={t("Gift code")} maxLength={20} autoFocus />
        <button className="btn btn-outline" disabled={busy || code.length < 5}>{busy ? <Spinner /> : t("Redeem")}</button>
      </div>
      <FormError error={error} />
    </form>
  );
}

function WalletCard() {
  const { profile } = useAuth();
  const plus = profile.plusUntil && new Date(profile.plusUntil).getTime() > Date.now();
  return (
    <div className="card stack sm">
      <b>{t("Wallet")}</b>
      {!profile.credit && !profile.owedFee && <span className="small muted">{t("No credit yet. Gift cards and referrals add credit here.")}</span>}
      {plus && <div className="info-row"><span className="row" style={{ gap: 6 }}><Icon name="gem" size={15} style={{ color: "#a78bfa" }} />{t("Jatrify Plus")}</span><span className="small">{t("until {date}", { date: profile.plusUntil.slice(0, 10) })}</span></div>}
      {profile.credit > 0 && <div className="info-row"><span>{t("Jatrify credit")}</span><b style={{ color: "var(--green)" }}>{taka(profile.credit)}</b></div>}
      {profile.owedFee > 0 && <div className="info-row"><span>{t("Fee added to your next trip")}</span><b style={{ color: "var(--amber)" }}>{taka(profile.owedFee)}</b></div>}
      {profile.credit > 0 && <span className="tiny muted">{t("Credit comes off your next fares automatically. You can switch it off when booking.")}</span>}
      <GiftRedeem />
    </div>
  );
}

function LanguageCard() {
  return (
    <div className="card stack sm">
      <div className="row between"><div><b>{t("Language")}</b><div className="tiny muted">{t("Every screen in Jatrify")}</div></div><LangSwitch /></div>
      <hr className="divider" />
      <div className="row between"><div><b>{t("Appearance")}</b><div className="tiny muted">{t("Dark or light mode on this device")}</div></div><ThemeSwitch /></div>
    </div>
  );
}

// Trusted contacts: trips are shared with them automatically
function TrustedContacts() {
  const { profile, updateMyProfile } = useAuth();
  const toast = useToast();
  const [list, setList] = useState(profile.trustedContacts || []);
  const [adding, setAdding] = useState(false);
  const [c, setC] = useState({ name: "", phone: "", email: "" });
  const [error, setError] = useState("");
  const save = async (next, autoShare = profile.autoShare) => {
    setError("");
    try { await updateMyProfile({ trustedContacts: next, autoShare }); setList(next); return true; }
    catch (err) { setError(err.message); return false; }
  };
  return (
    <div className="card stack">
      <div className="row between"><b className="row" style={{ gap: 8 }}><Icon name="shield" size={18} style={{ color: "var(--gold)" }} />{t("Trusted contacts")}</b>
        {!adding && list.length < 3 && <button className="link-btn" onClick={() => setAdding(true)}><Icon name="plus" size={16} />{t("Add")}</button>}</div>
      <p className="small muted">{t("Family or friends who can follow your trips live. Contacts with an email get the link automatically; for phone numbers you get a one-tap WhatsApp button during the trip.")}</p>
      {list.map((x, i) => (
        <div key={i} className="row between small">
          <span><b>{x.name}</b> <span className="muted">{x.phone || x.email}</span></span>
          <button className="icon-btn sm" aria-label={t("Remove {name}", { name: x.name })} onClick={() => save(list.filter((_, j) => j !== i))}><Icon name="close" size={15} /></button>
        </div>
      ))}
      {adding && (
        <form className="stack sm" onSubmit={async (e) => { e.preventDefault(); if (await save([...list, c])) { setAdding(false); setC({ name: "", phone: "", email: "" }); toast.success(t("{name} added", { name: c.name })); } }}>
          <input className="input" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} placeholder={t("Name, e.g. Mum")} aria-label={t("Contact name")} maxLength={40} required />
          <input className="input" value={c.phone} onChange={(e) => setC({ ...c, phone: e.target.value })} placeholder={t("Mobile, e.g. 01712345678")} aria-label={t("Contact mobile")} inputMode="tel" />
          <input className="input" type="email" value={c.email} onChange={(e) => setC({ ...c, email: e.target.value })} placeholder={t("Email (optional)")} aria-label={t("Contact email")} />
          <div className="row"><button className="btn btn-gold grow" disabled={!c.name.trim() || (!c.phone.trim() && !c.email.trim())}>{t("Save contact")}</button><button type="button" className="btn btn-ghost" onClick={() => setAdding(false)}>{t("Cancel")}</button></div>
        </form>
      )}
      <FormError error={error} />
      {list.length > 0 && (
        <label className="credit-toggle">
          <input type="checkbox" checked={!!profile.autoShare} onChange={(e) => save(list, e.target.checked)} />
          <Icon name="share" size={18} /><span className="grow">{t("Share every trip automatically")}</span>
        </label>
      )}
    </div>
  );
}

// Drivers the rider saved as favourites or never wants again
function MyDrivers() {
  const { user, refreshProfile } = useAuth();
  const [list, setList] = useState(null);
  const load = () => api(`/users/${enc(user.email)}/drivers`).then(setList).catch(() => setList([]));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!list || !list.length) return null;
  const remove = async (d) => { await api(`/users/${enc(user.email)}/drivers`, { method: "POST", body: { target: d.email, list: d.list, on: false } }); await refreshProfile(); load(); };
  return (
    <div className="card stack sm">
      <b>{t("My drivers")}</b>
      {list.map((d) => (
        <div key={d.email + d.list} className="row between small">
          <span className="row" style={{ gap: 8 }}><Icon name={d.list === "favourite" ? "heart" : "ban"} size={15} style={{ color: d.list === "favourite" ? "var(--gold)" : "var(--red)" }} /><b>{d.name}</b><span className="tiny muted">{d.list === "favourite" ? t("Gets your requests first") : t("Never matched")}</span></span>
          <button className="icon-btn sm" aria-label={t("Remove {name}", { name: d.name })} onClick={() => remove(d)}><Icon name="close" size={15} /></button>
        </div>
      ))}
    </div>
  );
}

// Change password (email accounts) or add one (Google accounts)
const STRONG = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;
function PasswordCard() {
  const { hasPassword, usesGoogle, changePassword, addPassword } = useAuth();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const reset = () => { setOpen(false); setCurrent(""); setNext(""); setConfirm(""); setError(""); };
  const submit = async (e) => {
    e.preventDefault(); setError("");
    if (!STRONG.test(next)) { setError(t("Use at least 8 characters with a letter and a number.")); return; }
    if (next !== confirm) { setError(t("The two new passwords don't match.")); return; }
    setBusy(true);
    try {
      if (hasPassword) { await changePassword(current, next); toast.success(t("Password changed")); }
      else { await addPassword(next); toast.success(t("Password added"), t("You can now also log in with your email and this password.")); }
      reset();
    } catch (err) { setError(err.message); }
    setBusy(false);
  };
  return (
    <div className="card stack">
      <div className="row between">
        <b>{t("Password")}</b>
        {!open && <button className="link-btn" onClick={() => setOpen(true)}><Icon name="key" size={16} />{hasPassword ? t("Change") : t("Add a password")}</button>}
      </div>
      {!open && (
        <p className="small muted">
          {hasPassword && usesGoogle ? t("You can log in with Google or with your email and password.")
            : hasPassword ? t("You log in with your email and password.")
              : t("You log in with Google. Add a password if you'd also like to log in with your email.")}
        </p>
      )}
      {open && (
        <form className="stack sm" onSubmit={submit}>
          {hasPassword && (
            <div className="field"><label className="label" htmlFor="pw-cur">{t("Current password")}</label>
              <PasswordInput id="pw-cur" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></div>
          )}
          <div className="field"><label className="label" htmlFor="pw-new">{t("New password")}</label>
            <PasswordInput id="pw-new" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></div>
          <div className="field"><label className="label" htmlFor="pw-new2">{t("Repeat new password")}</label>
            <PasswordInput id="pw-new2" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></div>
          <span className="tiny muted">{t("At least 8 characters, with a letter and a number.")}</span>
          <FormError error={error} />
          <div className="row">
            <button className="btn btn-gold grow" disabled={busy}>{busy ? <Spinner /> : hasPassword ? t("Change password") : t("Add password")}</button>
            <button type="button" className="btn btn-ghost" onClick={reset}>{t("Cancel")}</button>
          </div>
        </form>
      )}
    </div>
  );
}

// Home, Work and other favourite places, shown first when booking
function SavedPlaces() {
  const { profile, updateSavedPlaces } = useAuth();
  const toast = useToast();
  const list = profile.savedPlaces || [];
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState("");
  const [place, setPlace] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const taken = list.map((p) => p.label.toLowerCase());
  const startAdd = () => { setAdding(true); setPlace(null); setError(""); setLabel(!taken.includes("home") ? "Home" : !taken.includes("work") ? "Work" : ""); };
  const save = async (next, msg) => {
    setBusy(true); setError("");
    try { await updateSavedPlaces(next); toast.success(msg); setAdding(false); } catch (err) { setError(err.message); }
    setBusy(false);
  };
  const icon = (l) => (/^home$/i.test(l) ? "home" : /^work$/i.test(l) ? "briefcase" : "star");
  return (
    <div className="card stack">
      <div className="row between"><b>{t("Saved places")}</b>{!adding && list.length < 6 && <button className="link-btn" onClick={startAdd}><Icon name="plus" size={16} />{t("Add")}</button>}</div>
      {list.length === 0 && !adding && <p className="small muted">{t("Save Home and Work to book them in one tap.")}</p>}
      {list.map((p) => (
        <div key={p.label} className="row" style={{ gap: 10 }}>
          <span className="icon-btn sm" style={{ color: "var(--gold)" }}><Icon name={icon(p.label)} size={16} /></span>
          <div className="grow" style={{ minWidth: 0 }}><div className="bold small">{t(p.label)}</div><div className="tiny muted ellipsis">{p.name}</div></div>
          <button className="icon-btn sm" aria-label={`Remove ${p.label}`} disabled={busy} onClick={() => save(list.filter((x) => x !== p), t("{name} removed", { name: t(p.label) }))}><Icon name="trash" size={15} /></button>
        </div>
      ))}
      {adding && (
        <form className="stack sm" onSubmit={(e) => { e.preventDefault(); save([...list.filter((x) => x.label.toLowerCase() !== label.trim().toLowerCase()), { ...place, label: label.trim() }], t("{name} saved", { name: t(label.trim()) })); }}>
          <div className="chips">{["Home", "Work", "Gym"].map((l) => <button type="button" key={l} className={`chip ${label === l ? "active" : ""}`} onClick={() => setLabel(l)}>{t(l)}</button>)}</div>
          <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t("Name")} maxLength={24} required aria-label={t("Saved place name")} />
          <PlaceInput kind="to" value={place} onChange={setPlace} placeholder={t("Search address")} />
          <FormError error={error} />
          <div className="row"><button className="btn btn-gold grow" disabled={busy || !place || !label.trim()}>{busy ? <Spinner /> : t("Save")}</button><button type="button" className="btn btn-ghost" onClick={() => setAdding(false)}>{t("Cancel")}</button></div>
        </form>
      )}
    </div>
  );
}

export default function Profile() {
  useTitle(t("Profile"));
  const { profile, role, updateMyProfile, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: profile.name, phone: profile.phone, location: profile.location, photo: profile.photo, gender: profile.gender || "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const changed = ["name", "phone", "location", "photo", "gender"].some((k) => (form[k] || "") !== (profile[k] || ""));

  return (
    <>
      <PageHead title={t("Profile")} sub={t("This is how riders, drivers and fleet owners see you.")} />
      <div className="grid aside">
        <form className="card stack lg" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setError("");
          try { await updateMyProfile(form); toast.success(t("Profile saved")); } catch (err) { setError(err.message); }
          setBusy(false);
        }}>
          <div className="row">
            <Avatar name={form.name} photo={form.photo} size="xl" />
            <div className="field grow">
              <label className="label" htmlFor="pphoto">{t("Photo link")}</label>
              <input id="pphoto" className="input" value={form.photo} onChange={set("photo")} placeholder="https://…" />
              <span className="hint">{t("Paste a link to an image, or leave empty to use your initials.")}</span>
            </div>
          </div>
          <div className="field"><label className="label" htmlFor="pname">{t("Full name")}</label>
            <input id="pname" className="input" value={form.name} onChange={set("name")} required /></div>
          <div className="grid two">
            <div className="field"><label className="label" htmlFor="pphone">{t("Phone")}</label>
              <input id="pphone" className="input" value={form.phone} onChange={set("phone")} /></div>
            <div className="field"><label className="label" htmlFor="ploc">{t("City")}</label>
              <input id="ploc" className="input" value={form.location} onChange={set("location")} /></div>
          </div>
          <div className="field"><label className="label" htmlFor="pgender">{t("Gender")} <span className="muted">({t("optional")})</span></label>
            <select id="pgender" className="select input" value={form.gender} onChange={set("gender")}>
              <option value="">{t("Prefer not to say")}</option>
              <option value="female">{t("Female")}</option>
              <option value="male">{t("Male")}</option>
              <option value="other">{t("Other")}</option>
            </select>
            <span className="hint">{profile.role === "driver" ? t("Riders who ask for a woman driver are matched with drivers who set Female.") : t("If you set Female, you can ask for a woman driver when booking.")}</span></div>
          <FormError error={error} />
          <div><button className="btn btn-gold" disabled={busy || !changed}>{busy ? <Spinner /> : t("Save changes")}</button></div>
        </form>
        <div className="stack lg">
        <WalletCard />
        {role !== "admin" && <ReferralCard />}
        {role !== "admin" && <TrustedContacts />}
        {role !== "admin" && <MyDrivers />}
        <SavedPlaces />
        <NotificationsCard />
        <InstallCard />
        <LanguageCard />
        <PasswordCard />
        <div className="card stack">
          <b>{t("Account")}</b>
          <div>
            <div className="info-row"><span>{t("Email")}</span><span className="ellipsis" style={{ maxWidth: 180 }}>{profile.email}</span></div>
            <div className="info-row"><span>{t("Account type")}</span><span>{roleLabel(role)}</span></div>
            <div className="info-row"><span>{t("Member since")}</span><span>{dateTime(profile.createdAt)}</span></div>
          </div>
          <button className="btn btn-outline" onClick={async () => { await logout(); navigate("/"); }}><Icon name="logout" />{t("Log out")}</button>
        </div>
        </div>
      </div>
    </>
  );
}
