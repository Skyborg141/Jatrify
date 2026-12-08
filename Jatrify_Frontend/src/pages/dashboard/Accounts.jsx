import { useCallback, useEffect, useState } from "react";
import Icon from "../../components/Icons";
import { Empty, FormError, Modal, PageLoading, Spinner, Stat, useToast } from "../../components/ui";
import { useAuth } from "../../auth/AuthProvider";
import { api, enc } from "../../lib/api";
import { dateTime, taka } from "../../lib/format";
import { t } from "../../lib/i18n";
import useTitle from "../../hooks/useTitle";
import { PageHead } from "./DashboardLayout";

// Demo bKash payment: any 8–12 letters and numbers
function BkashForm({ amount, onPaid, label }) {
  const [txn, setTxn] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form className="stack sm" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setError("");
      try { await onPaid(txn); setTxn(""); } catch (err) { setError(err.message); }
      setBusy(false);
    }}>
      <div className="panel small text-2">
        {t("Send {amount} with bKash and enter the Transaction ID from the confirmation SMS.", { amount: taka(amount) })}
        <div className="tiny muted" style={{ marginTop: 6 }}>{t("Demo project: no real money moves. Any 8–12 letters and numbers work, e.g. 9A7B6C5D4E.")}</div>
      </div>
      <input className="input mono" value={txn} onChange={(e) => setTxn(e.target.value.toUpperCase())} maxLength={12} placeholder={t("Transaction ID")} aria-label={t("Transaction ID")} />
      <FormError error={error} />
      <button className="btn btn-gold btn-lg" disabled={busy || txn.length < 8}>{busy ? <Spinner /> : label}</button>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Jatrify Plus
// ---------------------------------------------------------------------------
export function Plus() {
  useTitle(t("Jatrify Plus"));
  const { user, refreshProfile } = useAuth();
  const toast = useToast();
  const [info, setInfo] = useState(null);
  const [joining, setJoining] = useState(false);
  const load = useCallback(() => api(`/plus?email=${enc(user.email)}`).then(setInfo).catch(() => setInfo({ price: 299, offPct: 10, offMax: 50, active: false, saved: 0 })), [user.email]);
  useEffect(() => { load(); }, [load]);
  if (!info) return <PageLoading />;
  const perks = [
    ["bolt", t("No busy-time prices"), t("Pay the normal fare even when demand is high. Jatrify pays the driver the difference.")],
    ["tag", t("{pct}% off every trip", { pct: info.offPct }), t("Up to {max} off each ride, rental, parcel or intercity trip.", { max: taka(info.offMax) })],
    ["heart", t("Same great drivers"), t("Drivers still earn their full fare, so they're happy to take Plus trips.")],
  ];
  return (
    <>
      <PageHead title={t("Jatrify Plus")} sub={t("A monthly membership that makes every trip cheaper.")} />
      <div className="grid aside">
        <div className="stack lg">
          <div className="card plus-hero stack">
            <div className="row" style={{ gap: 12 }}>
              <Icon name="gem" size={30} className="gem" />
              <div className="grow">
                <b style={{ fontSize: 20 }}>{info.active ? t("You're a Plus member") : t("{price} a month", { price: taka(info.price) })}</b>
                <div className="small muted">{info.active ? t("Active until {date}", { date: info.until.slice(0, 10) }) : t("30 days, no automatic renewal.")}</div>
              </div>
            </div>
            {perks.map(([icon, title, text]) => (
              <div key={title} className="row" style={{ gap: 12, alignItems: "flex-start" }}>
                <Icon name={icon} size={20} style={{ color: "var(--gold)", flexShrink: 0, marginTop: 2 }} />
                <div><b>{title}</b><div className="small muted">{text}</div></div>
              </div>
            ))}
            {!joining && <button className="btn btn-gold btn-lg" onClick={() => setJoining(true)}>{info.active ? t("Add 30 more days") : t("Join for {price}", { price: taka(info.price) })}</button>}
            {joining && (
              <BkashForm amount={info.price} label={t("Pay and join")} onPaid={async (txn) => {
                await api("/plus/join", { method: "POST", body: { email: user.email, transactionId: txn } });
                await refreshProfile(); await load(); setJoining(false);
                toast.success(t("Welcome to Jatrify Plus"), t("Your next trips are cheaper."));
              }} />
            )}
          </div>
        </div>
        <div className="stack">
          <Stat label={t("Saved with Plus")} value={taka(info.saved)} icon="wallet" accent />
          <div className="card small text-2">{t("Plus discounts come off the price you see before booking. Promo codes and credit still work on top.")}</div>
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Family and business accounts
// ---------------------------------------------------------------------------
function csv(rows) {
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return rows.map((r) => r.map(esc).join(",")).join("\n");
}

function Report({ group, onClose }) {
  const { user } = useAuth();
  const [month, setMonth] = useState(new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 7));
  const [rep, setRep] = useState(null);
  useEffect(() => { setRep(null); api(`/groups/${group._id}/report?email=${enc(user.email)}&month=${month}`).then(setRep).catch(() => setRep({ rides: [], total: 0 })); }, [group._id, month, user.email]);
  const download = () => {
    const rows = [["Date", "Rider", "Email", "From", "To", "Type", "Km", "Fare (BDT)", "Purpose"], ...rep.rides.map((r) => [r.date.slice(0, 16).replace("T", " "), r.rider, r.riderEmail, r.from, r.to, r.type, r.km, r.fare, r.note])];
    const blob = new Blob([csv(rows)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${group.name.replace(/[^a-z0-9]+/gi, "-")}-${month}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <Modal title={t("Trips for {name}", { name: group.name })} onClose={onClose} width={720}>
      <div className="stack">
        <div className="row between wrap" style={{ gap: 10 }}>
          <input className="input" type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label={t("Month")} style={{ maxWidth: 190 }} />
          {rep && <b>{t("{n} trips · {amount}", { n: rep.rides.length, amount: taka(rep.total) })}</b>}
          {rep && rep.rides.length > 0 && <button className="btn btn-outline btn-sm" onClick={download}><Icon name="upload" size={15} style={{ transform: "rotate(180deg)" }} />{t("Download CSV")}</button>}
        </div>
        {!rep ? <div className="center" style={{ padding: 30 }}><Spinner /></div> : rep.rides.length === 0 ? <p className="small muted">{t("No trips this month.")}</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>{t("When")}</th><th>{t("Rider")}</th><th>{t("Trip")}</th><th>{t("Fare")}</th></tr></thead>
              <tbody>{rep.rides.map((r) => (
                <tr key={r._id}><td className="small">{dateTime(r.date)}</td><td className="small">{r.rider}</td>
                  <td className="small">{r.from} → {r.to}{r.note && <div className="tiny muted">{r.note}</div>}</td><td><b className="small">{taka(r.fare)}</b></td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
}

function OwnedGroup({ g, onChange }) {
  const { user } = useAuth();
  const toast = useToast();
  const [invite, setInvite] = useState("");
  const [limit, setLimit] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [paying, setPaying] = useState(false);
  const [report, setReport] = useState(false);
  const family = g.type === "family";
  const members = g.members.filter((m) => m.status !== "removed");
  const send = async (e) => {
    e.preventDefault(); setBusy(true); setError("");
    try { onChange(await api(`/groups/${g._id}/invite`, { method: "POST", body: { email: user.email, member: invite, limit: Number(limit) || 0 } })); setInvite(""); setLimit(""); toast.success(t("Invite sent")); }
    catch (err) { setError(err.message); }
    setBusy(false);
  };
  const update = async (m, body) => {
    try { onChange(await api(`/groups/${g._id}/members`, { method: "PATCH", body: { email: user.email, member: m.email, ...body } })); }
    catch (err) { toast.error(t("Couldn't update"), err.message); }
  };
  return (
    <div className="card stack">
      <div className="row between wrap" style={{ gap: 8 }}>
        <b className="row" style={{ gap: 8, fontSize: 18 }}><Icon name={family ? "users" : "building"} size={20} style={{ color: "var(--gold)" }} />{g.name}</b>
        <button className="btn btn-ghost btn-sm" onClick={() => setReport(true)}><Icon name="list" size={15} />{t("Trips & report")}</button>
      </div>
      <div className="grid three" style={{ gap: 10 }}>
        <div><div className="tiny muted">{t("This month")}</div><b>{taka(g.monthSpent)}</b> <span className="tiny muted">· {t("{n} trips", { n: g.monthTrips })}</span></div>
        <div><div className="tiny muted">{t("To pay")}</div><b style={{ color: g.due > 0 ? "var(--gold)" : undefined }}>{taka(g.due)}</b></div>
        <div><div className="tiny muted">{t("Paid so far")}</div><b>{taka(g.paidTotal)}</b></div>
      </div>
      {g.due > 0 && (paying ? (
        <BkashForm amount={g.due} label={t("Pay {amount}", { amount: taka(g.due) })} onPaid={async (txn) => { onChange(await api(`/groups/${g._id}/settle`, { method: "POST", body: { email: user.email, transactionId: txn } })); setPaying(false); toast.success(t("Bill paid")); }} />
      ) : <button className="btn btn-gold" style={{ alignSelf: "flex-start" }} onClick={() => setPaying(true)}>{t("Pay the bill")}</button>)}
      <div>
        <b className="small">{family ? t("Family members") : t("Employees")}</b>
        {members.length === 0 && <p className="small muted">{family ? t("Invite family members who already have a Jatrify account.") : t("Invite employees who already have a Jatrify account.")}</p>}
        {members.map((m) => (
          <div key={m.email} className="member-row">
            <div className="grow" style={{ minWidth: 160 }}><b className="small">{m.name}</b><div className="tiny muted">{m.email}{m.status === "invited" ? ` · ${t("Invited")}` : ` · ${t("{amount} this month", { amount: taka(m.monthSpent) })}`}</div></div>
            {family && (
              <label className="tiny row" style={{ gap: 6 }}>{t("Monthly limit")}
                <input className="input" type="number" min="0" step="100" defaultValue={m.limit || ""} placeholder={t("None")} style={{ width: 100, height: 36 }}
                  onBlur={(e) => { const v = Number(e.target.value) || 0; if (v !== (m.limit || 0)) update(m, { limit: v }); }} aria-label={t("Monthly limit for {name}", { name: m.name })} />
              </label>
            )}
            <button className="icon-btn sm" aria-label={t("Remove {name}", { name: m.name })} onClick={() => update(m, { remove: true })}><Icon name="close" size={15} /></button>
          </div>
        ))}
      </div>
      <form className="stack sm" onSubmit={send}>
        <div className="row wrap" style={{ gap: 8 }}>
          <input className="input grow" type="email" value={invite} onChange={(e) => setInvite(e.target.value)} placeholder={t("Their Jatrify email")} aria-label={t("Their Jatrify email")} required style={{ minWidth: 200 }} />
          {family && <input className="input" type="number" min="0" step="100" value={limit} onChange={(e) => setLimit(e.target.value)} placeholder={t("Limit ৳/month")} aria-label={t("Monthly limit")} style={{ width: 140 }} />}
          <button className="btn btn-outline" disabled={busy}>{busy ? <Spinner /> : t("Invite")}</button>
        </div>
        <FormError error={error} />
      </form>
      {report && <Report group={g} onClose={() => setReport(false)} />}
    </div>
  );
}

export function Groups() {
  useTitle(t("Family & business"));
  const { user } = useAuth();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [creating, setCreating] = useState(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(() => api(`/groups?email=${enc(user.email)}`).then(setData).catch(() => setData({ owned: [], memberOf: [] })), [user.email]);
  useEffect(() => { load(); }, [load]);
  if (!data) return <PageLoading />;
  const hasFamily = data.owned.some((g) => g.type === "family");
  const replace = (g) => setData((d) => ({ ...d, owned: d.owned.map((x) => (x._id === g._id ? g : x)) }));
  const create = async (e) => {
    e.preventDefault(); setError("");
    try { await api("/groups", { method: "POST", body: { email: user.email, type: creating, name } }); setCreating(null); setName(""); load(); toast.success(creating === "family" ? t("Family account created") : t("Business account created")); }
    catch (err) { setError(err.message); }
  };
  const respond = async (g, accept) => {
    try { await api(`/groups/${g._id}/respond`, { method: "PATCH", body: { email: user.email, accept } }); toast.info(accept ? t("You joined {name}", { name: g.name }) : t("Invite declined")); load(); }
    catch (err) { toast.error(t("Couldn't update"), err.message); }
  };
  const leave = async (g) => {
    try { await api(`/groups/${g._id}/leave`, { method: "POST", body: { email: user.email } }); toast.info(t("You left {name}", { name: g.name })); load(); }
    catch (err) { toast.error(t("Couldn't update"), err.message); }
  };
  return (
    <>
      <PageHead title={t("Family & business")} sub={t("Pay for family members' trips, or let employees ride on the company account.")}>
        <div className="row wrap" style={{ gap: 8 }}>
          {!hasFamily && <button className="btn btn-outline" onClick={() => setCreating("family")}><Icon name="users" />{t("Start a family account")}</button>}
          <button className="btn btn-gold" onClick={() => setCreating("business")}><Icon name="building" />{t("Add a business")}</button>
        </div>
      </PageHead>
      {data.memberOf.filter((g) => g.status === "invited").map((g) => (
        <div key={g._id} className="card row wrap" style={{ gap: 12, marginBottom: 14, borderColor: "rgba(245,197,66,.4)" }}>
          <Icon name={g.type === "family" ? "users" : "building"} size={22} style={{ color: "var(--gold)" }} />
          <div className="grow"><b>{g.type === "family" ? t("{name} wants to pay for your trips", { name: g.ownerName }) : t("{name} invited you to its business account", { name: g.name })}</b>
            <div className="small muted">{g.limit ? t("Monthly limit: {amount}", { amount: taka(g.limit) }) : t("You choose it as the payment when you book.")}</div></div>
          <button className="btn btn-gold btn-sm" onClick={() => respond(g, true)}>{t("Accept")}</button>
          <button className="btn btn-ghost btn-sm" onClick={() => respond(g, false)}>{t("Decline")}</button>
        </div>
      ))}
      <div className="stack lg">
        {data.owned.map((g) => <OwnedGroup key={g._id} g={g} onChange={replace} />)}
        {data.memberOf.filter((g) => g.status === "active").length > 0 && (
          <div className="card stack sm">
            <b>{t("Accounts that pay for you")}</b>
            {data.memberOf.filter((g) => g.status === "active").map((g) => (
              <div key={g._id} className="member-row">
                <Icon name={g.type === "family" ? "users" : "building"} size={18} style={{ color: "var(--gold)" }} />
                <div className="grow"><b className="small">{g.name}</b><div className="tiny muted">{g.type === "family" ? t("Paid by {name}", { name: g.ownerName }) : t("Business account")}{g.limit ? ` · ${t("limit {amount}/month", { amount: taka(g.limit) })}` : ""}</div></div>
                <button className="btn btn-ghost btn-sm" onClick={() => leave(g)}>{t("Leave")}</button>
              </div>
            ))}
          </div>
        )}
        {data.owned.length === 0 && data.memberOf.length === 0 && (
          <Empty icon="users" title={t("No family or business accounts yet")}>
            {t("A family account lets you pay for your parents' or children's trips and follow them live. A business account puts employees' work trips on one monthly bill with a downloadable report.")}
          </Empty>
        )}
      </div>
      {creating && (
        <Modal title={creating === "family" ? t("Start a family account") : t("Add a business account")} onClose={() => setCreating(null)} width={440}>
          <form className="stack" onSubmit={create}>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={creating === "family" ? t("Name (optional), e.g. Rahman family") : t("Company name")} aria-label={t("Name")} maxLength={60} required={creating === "business"} autoFocus />
            <p className="tiny muted">{creating === "family" ? t("You pay for trips family members book on this account. You can set a monthly limit for each person.") : t("Employees' work trips go on one bill. Download a monthly report for your accounts team.")}</p>
            <FormError error={error} />
            <button className="btn btn-gold btn-lg">{t("Create")}</button>
          </form>
        </Modal>
      )}
    </>
  );
}

export { BkashForm };
