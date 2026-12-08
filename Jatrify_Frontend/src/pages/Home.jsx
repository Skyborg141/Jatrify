import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Icon from "../components/Icons";
import VehicleArt from "../components/VehicleArt";
import MapView from "../components/MapView";
import PlaceInput from "../components/PlaceInput";
import { placesById, quote, rideTypes, tripDistanceKm } from "../lib/pricing";
import { encodePlace } from "../lib/geo";
import { useAuth } from "../auth/AuthProvider";
import { taka } from "../lib/format";
import { api, enc } from "../lib/api";
import useTitle from "../hooks/useTitle";
import { num, t } from "../lib/i18n";

const SAMPLE = { from: "bracu", to: "gulshan2" };

function BookingCard() {
  const { profile } = useAuth();
  const [from, setFrom] = useState(null);
  const [to, setTo] = useState(null);
  const navigate = useNavigate();
  const saved = profile?.savedPlaces || [];

  return (
    <form className="booking" onSubmit={(e) => { e.preventDefault(); navigate(`/ride?from=${enc(encodePlace(from))}&to=${enc(encodePlace(to))}`); }}>
      <div className="stack">
        <div className="trip-inputs">
          <PlaceInput kind="from" value={from} onChange={setFrom} placeholder={t("Pickup location")} exclude={to} saved={saved} locate />
          <PlaceInput kind="to" value={to} onChange={setTo} placeholder={t("Where to?")} exclude={from} saved={saved} />
        </div>
        <p className="tiny muted" style={{ marginTop: -4 }}>{t("Search any address in Dhaka, add stops, or schedule for later on the next screen.")}</p>
        <div className="row wrap" style={{ gap: 14 }}>
          <Link to="/ride?mode=rental" className="link-btn"><Icon name="hourglass" size={16} />{t("Hire by the hour")}</Link>
          <Link to="/ride?mode=parcel" className="link-btn"><Icon name="box" size={16} />{t("Send a parcel")}</Link>
        </div>
        <button className="btn btn-gold btn-lg btn-block" disabled={!from || !to}>{t("See prices")} <Icon name="arrowRight" /></button>
      </div>
    </form>
  );
}

function HeroMap() {
  const points = useMemo(() => [
    { ...placesById[SAMPLE.from], kind: "pickup" },
    { ...placesById[SAMPLE.to], kind: "dropoff" },
    { ...placesById.banani, kind: "dot" },
    { ...placesById.mohakhali, kind: "dot" },
    { ...placesById.badda, kind: "dot" },
    { ...placesById.notunbazar, kind: "dot" },
  ], []);
  const q = quote("go", tripDistanceKm(SAMPLE.from, SAMPLE.to));
  return (
    <div className="hero-map">
      <MapView points={points} route progress={0.42} padding={90} />
      <div className="float-card" style={{ left: 20, top: 20 }}>
        <div className="ic"><Icon name="car" style={{ color: "var(--gold)", width: 22 }} /></div>
        <div>
          <div className="bold">{t("Jatrify Go")}</div>
          <div className="tiny muted">{t("Driver arriving in 4 min")}</div>
        </div>
      </div>
      <div className="float-card" style={{ right: 20, bottom: 36, animationDelay: "1.2s" }}>
        <div>
          <div className="tiny muted">{t("BRAC University → Gulshan 2")}</div>
          <div className="row" style={{ gap: 8 }}><span className="bold" style={{ fontSize: 20 }}>{taka(q.fare)}</span><span className="tiny muted">· {q.km} km · upfront fare</span></div>
        </div>
      </div>
    </div>
  );
}

export default function Home() {
  useTitle("");
  const [stats, setStats] = useState(null);
  useEffect(() => { api("/stats/public").then(setStats).catch(() => {}); }, []);
  const sampleKm = tripDistanceKm("dhanmondi", "gulshan1");

  return (
    <>
      <section className="hero">
        <div className="container hero-grid">
          <div className="fade-in">
            <span className="eyebrow"><Icon name="sparkle" size={14} />{t("Rides across Dhaka")}</span>
            <h1 style={{ marginTop: 14 }}>{t("Go anywhere.")}<span className="gold">{t("Pay what you see.")}</span></h1>
            <p className="hero-sub">{t("Book a motorbike, CNG, car or van in seconds. Your fare is fixed before you ride, so there's no bargaining and no surprises.")}</p>
            <BookingCard />
          </div>
          <div className="fade-in" style={{ animationDelay: ".1s" }}><HeroMap /></div>
        </div>
      </section>

      <section className="section" id="types" style={{ paddingTop: 40 }}>
        <div className="container">
          <div className="section-head">
            <div>
              <span className="eyebrow">{t("Ride options")}</span>
              <h2 style={{ marginTop: 8 }}>{t("A ride for every trip")}</h2>
            </div>
            <p className="muted hide-sm" style={{ maxWidth: 360 }}>{t("Sample fares for Dhanmondi 27 → Gulshan 1 ({n} km).", { n: sampleKm })}</p>
          </div>
          <div className="grid types-grid">
            {rideTypes.map((rt) => (
              <Link to="/ride" key={rt.id} className="type-card">
                <div className="art"><VehicleArt type={rt.id} /></div>
                <div className="row between"><b style={{ fontSize: 17 }}>{t(rt.short)}</b><span className="tiny muted row" style={{ gap: 4 }}><Icon name="user" size={13} />{num(rt.seats)}</span></div>
                <div className="small muted">{t(rt.blurb)}</div>
                <div className="small" style={{ marginTop: 6 }}>{t("from")} <b>{taka(quote(rt.id, sampleKm).fare)}</b></div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 20 }}>
        <div className="container split">
          <div className="cta-panel light" id="drive">
            <div>
              <span className="eyebrow" style={{ color: "#a16207" }}>{t("Drive")}</span>
              <h3 style={{ marginTop: 10 }}>{t("Drive when you want.")}<br />{t("Earn on every trip.")}</h3>
              <ul>
                <li><Icon name="checkCircle" />{t("Apply to drive an approved vehicle from a local fleet")}</li>
                <li><Icon name="checkCircle" />{t("Go online with one tap and accept nearby requests")}</li>
                <li><Icon name="checkCircle" />{t("See every trip and your earnings in your dashboard")}</li>
              </ul>
            </div>
            <div className="row wrap">
              <Link to="/signup?role=driver" className="btn btn-lg" style={{ background: "#0a0a0b", color: "#fff" }}>{t("Become a driver")}</Link>
            </div>
            <div className="cta-art"><VehicleArt type="moto" /></div>
          </div>
          <div className="cta-panel goldbg" id="fleet">
            <div>
              <span className="eyebrow" style={{ color: "var(--gold-ink)" }}>{t("Fleet owners")}</span>
              <h3 style={{ marginTop: 10 }}>{t("Put your vehicles to work.")}</h3>
              <ul>
                <li><Icon name="checkCircle" />{t("List cars, CNGs, bikes and vans for approval")}</li>
                <li><Icon name="checkCircle" />{t("Review driver applications and choose who drives")}</li>
                <li><Icon name="checkCircle" />{t("Track trips, earnings and vehicle condition reports")}</li>
              </ul>
            </div>
            <div className="row wrap">
              <Link to="/signup?role=owner" className="btn btn-lg" style={{ background: "#0a0a0b", color: "#fff" }}>{t("Add your fleet")}</Link>
            </div>
            <div className="cta-art"><VehicleArt type="xl" /></div>
          </div>
        </div>
      </section>

      <section className="section" id="safety">
        <div className="container">
          <div className="section-head">
            <div>
              <span className="eyebrow">{t("Safety & trust")}</span>
              <h2 style={{ marginTop: 8 }}>{t("Built for peace of mind")}</h2>
            </div>
          </div>
          <div className="grid four">
            {[
              ["shield", "Approved vehicles", "Every vehicle is checked and approved by the Jatrify team before it can take rides."],
              ["users", "Chosen drivers", "Fleet owners review each driver's licence and experience before handing over the keys."],
              ["share", "Share your trip", "Send a live link so family can follow your car, driver and number plate until you arrive."],
              ["siren", "Help in one tap", "The Safety button calls 999 or alerts the Jatrify safety team with your trip and location."],
              ["message", "Chat in the app", "Message your driver without sharing your phone number, with quick replies for pickup."],
              ["receipt", "Upfront fares", "The exact fare by road distance before you book. Busy-time prices are always shown first."],
              ["calendar", "Book ahead", "Schedule a ride up to 7 days ahead for flights, exams or early meetings."],
              ["star", "Two-way ratings", "Riders rate drivers and drivers rate riders, which keeps every trip respectful."],
            ].map(([ic, t, d]) => (
              <div className="feature" key={t}>
                <div className="ic"><Icon name={ic} /></div>
                <h4>{t}</h4>
                <p className="small muted">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="stats-band">
        <div className="container">
          <div className="grid three center">
            <div><div className="big-num">{stats ? stats.trips : "—"}</div><div className="muted">{t("trips completed")}</div></div>
            <div><div className="big-num">{stats ? stats.drivers : "—"}</div><div className="muted">{t("drivers signed up")}</div></div>
            <div><div className="big-num">{stats ? stats.vehicles : "—"}</div><div className="muted">{t("approved vehicles")}</div></div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container split" style={{ alignItems: "center" }}>
          <div>
            <span className="eyebrow">{t("How it works")}</span>
            <h2 style={{ marginTop: 8, fontSize: "clamp(28px,3.4vw,42px)", fontWeight: 800 }}>{t("From request to drop-off in four steps")}</h2>
          </div>
          <div className="steps-list">
            {[
              ["Set your trip", "Search any address in Dhaka, add up to two stops, or schedule it for later."],
              ["Pick a ride", "Compare Moto, CNG, Go, Premier and XL with fixed prices."],
              ["Meet your driver", "Watch them come to you live on the map, with their name, vehicle and number plate."],
              ["Pay and rate", "Pay cash or bKash at the end, rate your trip and add a tip if you like."],
            ].map(([ti, d], i) => (
              <div key={ti}><span className="n">{i + 1}</span><div><b>{t(ti)}</b><p className="small muted">{t(d)}</p></div></div>
            ))}
            <Link to="/ride" className="btn btn-gold btn-lg" style={{ marginTop: 8, justifySelf: "start" }}>{t("Book your first ride")} <Icon name="arrowRight" /></Link>
          </div>
        </div>
      </section>
    </>
  );
}
