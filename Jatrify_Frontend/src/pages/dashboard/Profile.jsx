import { useState } from "react";
import { useNavigate } from "react-router-dom";
import Icon from "../../components/Icons";
import { Avatar, FormError, Spinner, useToast } from "../../components/ui";
import { useAuth } from "../../auth/AuthProvider";
import { dateTime, roleLabel } from "../../lib/format";
import useTitle from "../../hooks/useTitle";
import PlaceInput from "../../components/PlaceInput";
import { PageHead } from "./DashboardLayout";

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
      <div className="row between"><b>Saved places</b>{!adding && list.length < 6 && <button className="link-btn" onClick={startAdd}><Icon name="plus" size={16} />Add</button>}</div>
      {list.length === 0 && !adding && <p className="small muted">Save Home and Work to book them in one tap.</p>}
      {list.map((p) => (
        <div key={p.label} className="row" style={{ gap: 10 }}>
          <span className="icon-btn sm" style={{ color: "var(--gold)" }}><Icon name={icon(p.label)} size={16} /></span>
          <div className="grow" style={{ minWidth: 0 }}><div className="bold small">{p.label}</div><div className="tiny muted ellipsis">{p.name}</div></div>
          <button className="icon-btn sm" aria-label={`Remove ${p.label}`} disabled={busy} onClick={() => save(list.filter((x) => x !== p), `${p.label} removed`)}><Icon name="trash" size={15} /></button>
        </div>
      ))}
      {adding && (
        <form className="stack sm" onSubmit={(e) => { e.preventDefault(); save([...list.filter((x) => x.label.toLowerCase() !== label.trim().toLowerCase()), { ...place, label: label.trim() }], `${label.trim()} saved`); }}>
          <div className="chips">{["Home", "Work", "Gym"].map((l) => <button type="button" key={l} className={`chip ${label === l ? "active" : ""}`} onClick={() => setLabel(l)}>{l}</button>)}</div>
          <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Name" maxLength={24} required aria-label="Saved place name" />
          <PlaceInput kind="to" value={place} onChange={setPlace} placeholder="Search address" />
          <FormError error={error} />
          <div className="row"><button className="btn btn-gold grow" disabled={busy || !place || !label.trim()}>{busy ? <Spinner /> : "Save"}</button><button type="button" className="btn btn-ghost" onClick={() => setAdding(false)}>Cancel</button></div>
        </form>
      )}
    </div>
  );
}

export default function Profile() {
  useTitle("Profile");
  const { profile, role, updateMyProfile, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: profile.name, phone: profile.phone, location: profile.location, photo: profile.photo });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const changed = ["name", "phone", "location", "photo"].some((k) => (form[k] || "") !== (profile[k] || ""));

  return (
    <>
      <PageHead title="Profile" sub="This is how riders, drivers and fleet owners see you." />
      <div className="grid aside">
        <form className="card stack lg" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setError("");
          try { await updateMyProfile(form); toast.success("Profile saved"); } catch (err) { setError(err.message); }
          setBusy(false);
        }}>
          <div className="row">
            <Avatar name={form.name} photo={form.photo} size="xl" />
            <div className="field grow">
              <label className="label" htmlFor="pphoto">Photo link</label>
              <input id="pphoto" className="input" value={form.photo} onChange={set("photo")} placeholder="https://…" />
              <span className="hint">Paste a link to an image, or leave empty to use your initials.</span>
            </div>
          </div>
          <div className="field"><label className="label" htmlFor="pname">Full name</label>
            <input id="pname" className="input" value={form.name} onChange={set("name")} required /></div>
          <div className="grid two">
            <div className="field"><label className="label" htmlFor="pphone">Phone</label>
              <input id="pphone" className="input" value={form.phone} onChange={set("phone")} /></div>
            <div className="field"><label className="label" htmlFor="ploc">City</label>
              <input id="ploc" className="input" value={form.location} onChange={set("location")} /></div>
          </div>
          <FormError error={error} />
          <div><button className="btn btn-gold" disabled={busy || !changed}>{busy ? <Spinner /> : "Save changes"}</button></div>
        </form>
        <div className="stack lg">
        <SavedPlaces />
        <div className="card stack">
          <b>Account</b>
          <div>
            <div className="info-row"><span>Email</span><span className="ellipsis" style={{ maxWidth: 180 }}>{profile.email}</span></div>
            <div className="info-row"><span>Account type</span><span>{roleLabel(role)}</span></div>
            <div className="info-row"><span>Member since</span><span>{dateTime(profile.createdAt)}</span></div>
          </div>
          <button className="btn btn-outline" onClick={async () => { await logout(); navigate("/"); }}><Icon name="logout" />Log out</button>
        </div>
        </div>
      </div>
    </>
  );
}
