import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { getLang } from "../lib/i18n";
import { getTheme } from "../lib/theme";

// A light map: dark map tiles with our own SVG markers and route on top. No map library needed.
// Everything is placed with the same Web Mercator projection the tiles use, so markers and
// routes line up exactly with the streets.
//
// Map labels follow the app language:
//  - Bangla: OpenStreetMap tiles (they show local Bangla names), darkened with a CSS filter.
//  - English: Esri's "Dark Gray" tiles with language=en, if VITE_ESRI_KEY is set (free ArcGIS
//    Location Platform key, 2 million tiles a month). Without the key, OpenStreetMap is used.
const TILE = 256;
const ESRI_KEY = import.meta.env.VITE_ESRI_KEY;
const esriOn = () => !!ESRI_KEY && getLang() !== "bn";
// Esri serves 512 px tiles, so its level is one lower than the 256 px zoom
const tileSource = () => (esriOn()
  ? { size: 512, dz: 1, cls: "", attrib: "© Esri, TomTom, Garmin, © OpenStreetMap contributors",
    url: (z, x, y) => `https://static-map-tiles-api.arcgis.com/arcgis/rest/services/static-basemap-tiles-service/v1/arcgis/${getTheme() === "light" ? "light-gray" : "dark-gray"}/static/tile/${z}/${y}/${x}?language=en&token=${encodeURIComponent(ESRI_KEY)}` }
  : { size: 256, dz: 0, cls: "osm", attrib: "© OpenStreetMap contributors",
    url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png` });
const DHAKA = { lat: 23.7808, lng: 90.4074 };

function project(lat, lng, z) {
  const scale = TILE * 2 ** z;
  const s = Math.sin((lat * Math.PI) / 180);
  return { x: ((lng + 180) / 360) * scale, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * scale };
}

function unproject(x, y, z) {
  const scale = TILE * 2 ** z;
  const lng = (x / scale) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / scale))) * 180) / Math.PI;
  return { lat, lng };
}
const MIN_Z = 6; // low enough to show a whole intercity trip
const MAX_Z = 18;

function useSize(ref) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const update = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

// Point at a given share (0..1) of a polyline's length, plus the polyline up to it
function along(pts, t) {
  if (pts.length < 2) return { end: pts[0], upto: pts };
  const seg = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y); seg.push(d); total += d; }
  let left = Math.max(0, Math.min(1, t)) * total;
  const upto = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (left <= seg[i - 1] || i === pts.length - 1) {
      const f = seg[i - 1] ? Math.min(1, left / seg[i - 1]) : 0;
      const end = { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * f, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * f };
      const angle = (Math.atan2(pts[i].y - pts[i - 1].y, pts[i].x - pts[i - 1].x) * 180) / Math.PI + 90;
      upto.push(end);
      return { end, upto, angle };
    }
    left -= seg[i - 1];
    upto.push(pts[i]);
  }
  return { end: pts[pts.length - 1], upto };
}

// Tiles and a lat/lng → screen converter for a map centred on world pixel (cx, cy) at zoom z
function makeView(z, cx, cy, w, h) {
  const left = cx - w / 2;
  const top = cy - h / 2;
  const tiles = [];
  const src = tileSource();
  const S = src.size;
  const tz = z - src.dz;
  const max = 2 ** tz;
  for (let tx = Math.floor(left / S); tx <= Math.floor((left + w) / S); tx++) {
    for (let ty = Math.floor(top / S); ty <= Math.floor((top + h) / S); ty++) {
      if (ty < 0 || ty >= max) continue;
      tiles.push({ key: `${S}/${tz}/${tx}/${ty}`, src: src.url(tz, ((tx % max) + max) % max, ty), x: tx * S - left, y: ty * S - top, size: S });
    }
  }
  const toScreen = (p) => { const q = project(p.lat, p.lng, z); return { x: q.x - left, y: q.y - top }; };
  return { z, cx, cy, tiles, toScreen };
}
const dist = (pointers) => { const [a, b] = [...pointers.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };

const line = (pts) => pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

function Car({ x, y, angle, big = true }) {
  if (!big) {
    return (
      <g transform={`translate(${x},${y}) rotate(${angle || 0})`} className="map-car">
        <rect x="-5.5" y="-9" width="11" height="18" rx="3.5" fill="#f5f5f4" stroke="#0a0a0b" strokeWidth="1.5" />
        <rect x="-3.8" y="-5.5" width="7.6" height="4" rx="1" fill="#0a0a0b" opacity=".75" />
      </g>
    );
  }
  return (
    <g transform={`translate(${x},${y})`}>
      <circle className="pulse" r="18" fill="#f5c542" opacity=".35" />
      <circle r="15" fill="#f5c542" stroke="#0a0a0b" strokeWidth="3" />
      <g transform={`rotate(${angle || 0})`}>
        <rect x="-5" y="-8.5" width="10" height="17" rx="3" fill="#0a0a0b" />
        <rect x="-3.4" y="-5" width="6.8" height="3.6" rx="1" fill="#f5c542" />
      </g>
    </g>
  );
}

/**
 * points:   [{ lat, lng, kind: "pickup" | "dropoff" | "stop" | "car" | "dot", label, heading }]
 * path:     route as [[lat, lng], …] (from the server). Without it, `route` draws a simple curve.
 * progress: 0..1 share of the route already travelled (that part turns gold, and the car sits at its end
 *           unless a "car" point is given)
 * cars:     nearby drivers [{ lat, lng, heading }]
 * approach: dashed line from the car to the pickup (driver on the way)
 */
/**
 * interactive: drag to move, wheel/pinch/buttons to zoom, "recenter" to fit the trip again
 * pick:        { start: {lat,lng}, onMove(center) } shows a pin in the middle; moving the map moves the spot
 */
export default function MapView({ points = [], path = null, route = false, progress = null, cars = [], approach = false, padding = 70, maxZoom = 16, className = "", interactive = false, pick = null, heat = null }) {
  const ref = useRef(null);
  const { w, h } = useSize(ref);
  const [loaded, setLoaded] = useState({});
  // When the user moves the map we keep their view; null = fit the trip automatically
  const [manual, setManual] = useState(() => (pick && pick.start ? { ...pick.start, z: 17 } : null));
  const drag = useRef(null);
  const fitKey = `${points.map((p) => `${p.kind}${p.lat.toFixed(4)}${p.lng.toFixed(4)}`).filter((k) => !k.startsWith("car")).join("|")}|${path ? path.length : 0}`;
  useEffect(() => { if (!pick) setManual(null); }, [fitKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (pick) setManual((m) => m || { ...(pick.start || DHAKA), z: 17 }); else setManual(null); }, [!!pick]); // eslint-disable-line react-hooks/exhaustive-deps

  const view = useMemo(() => {
    if (!w || !h) return null;
    if (manual) {
      const z = manual.z;
      const c = project(manual.lat, manual.lng, z);
      return makeView(z, c.x, c.y, w, h);
    }
    const pad = Math.min(padding, w * 0.14, h * 0.16); // smaller maps (phones) need less margin
    const fitPts = [...points];
    if (path && path.length) for (let i = 0; i < path.length; i += Math.max(1, Math.floor(path.length / 40))) fitPts.push({ lat: path[i][0], lng: path[i][1] });
    const pts = fitPts.length ? fitPts : [DHAKA];
    let z = fitPts.length > 1 ? maxZoom : fitPts.length ? 15 : 12;
    for (; z > MIN_Z && fitPts.length > 1; z--) {
      const ps = pts.map((p) => project(p.lat, p.lng, z));
      const spanX = Math.max(...ps.map((p) => p.x)) - Math.min(...ps.map((p) => p.x));
      const spanY = Math.max(...ps.map((p) => p.y)) - Math.min(...ps.map((p) => p.y));
      if (spanX <= w - pad * 2 && spanY <= h - pad * 2) break;
    }
    const ps = pts.map((p) => project(p.lat, p.lng, z));
    const cx = (Math.min(...ps.map((p) => p.x)) + Math.max(...ps.map((p) => p.x))) / 2;
    const cy = (Math.min(...ps.map((p) => p.y)) + Math.max(...ps.map((p) => p.y))) / 2;
    return makeView(z, cx, cy, w, h);
  }, [w, h, points, path, padding, maxZoom, manual]);

  // ---- moving and zooming ----
  const centerOf = () => view && unproject(view.cx, view.cy, view.z);
  const zoomBy = (d) => {
    if (!view) return;
    const c = centerOf();
    const next = { ...c, z: Math.max(MIN_Z, Math.min(MAX_Z, view.z + d)) };
    setManual(next);
    if (pick) pick.onMove({ lat: next.lat, lng: next.lng });
  };
  const onPointerDown = (e) => {
    if (!interactive || !view || e.button > 0) return;
    if (e.target.closest && e.target.closest(".map-controls")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const d = drag.current || { pointers: new Map() };
    d.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    d.start = { cx: view.cx, cy: view.cy, z: view.z };
    d.origin = { x: e.clientX, y: e.clientY };
    d.pinch = d.pointers.size === 2 ? dist(d.pointers) : null;
    d.moved = false;
    drag.current = d;
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d || !d.pointers.has(e.pointerId)) return;
    d.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (d.pinch && d.pointers.size === 2) {
      const ratio = dist(d.pointers) / d.pinch;
      if (ratio > 1.35 || ratio < 0.74) { zoomBy(ratio > 1 ? 1 : -1); d.pinch = dist(d.pointers); }
      return;
    }
    const dx = e.clientX - d.origin.x;
    const dy = e.clientY - d.origin.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
    const c = unproject(d.start.cx - dx, d.start.cy - dy, d.start.z);
    d.last = c;
    setManual({ ...c, z: d.start.z });
  };
  const onPointerUp = (e) => {
    const d = drag.current;
    if (!d) return;
    d.pointers.delete(e.pointerId);
    if (d.pointers.size === 0) {
      drag.current = null;
      if (pick && d.moved && d.last) pick.onMove({ lat: d.last.lat, lng: d.last.lng });
    }
  };
  const wheelAt = useRef(0);
  const onWheel = (e) => {
    if (!interactive) return;
    if (Date.now() - wheelAt.current < 250) return;
    wheelAt.current = Date.now();
    zoomBy(e.deltaY < 0 ? 1 : -1);
  };

  useEffect(() => setLoaded({}), [view && view.z]);

  const pickup = points.find((p) => p.kind === "pickup");
  const dropoff = points.find((p) => p.kind === "dropoff");
  const carPoint = points.find((p) => p.kind === "car");

  let routeD = null;
  let travelled = null;
  if (view && path && path.length > 1) {
    const sp = path.map(([lat, lng]) => view.toScreen({ lat, lng }));
    routeD = line(sp);
    if (progress != null) { const a = along(sp, progress); travelled = { d: line(a.upto), end: a.end, angle: a.angle }; }
  } else if (view && route && pickup && dropoff) {
    // Simple curve for previews without a real route
    const a = view.toScreen(pickup);
    const b = view.toScreen(dropoff);
    const c = { x: (a.x + b.x) / 2 - (b.y - a.y) * 0.18, y: (a.y + b.y) / 2 + (b.x - a.x) * 0.18 };
    const sp = [];
    for (let i = 0; i <= 40; i++) { const t = i / 40; sp.push({ x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * c.x + t * t * b.x, y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * c.y + t * t * b.y }); }
    routeD = line(sp);
    if (progress != null) { const r = along(sp, progress); travelled = { d: line(r.upto), end: r.end, angle: r.angle }; }
  }

  const car = carPoint && view ? { ...view.toScreen(carPoint), angle: carPoint.heading } : travelled && progress > 0 ? { ...travelled.end, angle: travelled.angle } : null;

  return (
    <div ref={ref} className={`map ${interactive ? "interactive" : ""} ${className}`}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onWheel={onWheel}>
      {view && (
        <div className={`tiles ${tileSource().cls}`}>
          {view.tiles.map((t) => (
            <img key={t.key} src={t.src} alt="" draggable="false" loading="lazy"
              onLoad={() => setLoaded((l) => ({ ...l, [t.key]: true }))}
              style={{ left: t.x, top: t.y, width: t.size, height: t.size, opacity: loaded[t.key] ? 1 : 0, transition: "opacity .4s ease" }} />
          ))}
        </div>
      )}
      {view && (
        <svg className="overlay">
          {heat && (() => {
            // Demand heat: one soft circle per ~1 km cell, stronger where more riders asked for rides
            const max = Math.max(1, ...heat.map((c) => c.count));
            return heat.map((c, i) => {
              const s = view.toScreen(c);
              const edge = view.toScreen({ lat: c.lat, lng: c.lng + 0.007 });
              const r = Math.max(14, Math.abs(edge.x - s.x));
              const a = 0.18 + 0.42 * (c.count / max);
              return <circle key={`h${i}`} className="heat" cx={s.x} cy={s.y} r={r} fill={c.open ? "#f97316" : "#f5c542"} fillOpacity={a} stroke="none" />;
            });
          })()}
          {cars.map((c, i) => { const s = view.toScreen(c); return <Car key={`n${i}`} x={s.x} y={s.y} angle={c.heading} big={false} />; })}
          {routeD && <path d={routeD} fill="none" stroke="#000" strokeOpacity=".55" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />}
          {routeD && <path className="route-line" d={routeD} fill="none" stroke={progress != null ? "#f5f5f4" : "#f5c542"} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />}
          {travelled && progress > 0 && <path d={travelled.d} fill="none" stroke="#f5c542" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />}
          {approach && car && pickup && (() => { const p = view.toScreen(pickup); return <path d={`M${car.x},${car.y} L${p.x},${p.y}`} stroke="#f5c542" strokeWidth="3" strokeDasharray="2 8" strokeLinecap="round" fill="none" />; })()}
          {points.map((p, i) => {
            const s = view.toScreen(p);
            if (p.kind === "pickup") return (
              <g key={i}>
                <circle className="pulse" cx={s.x} cy={s.y} r="14" fill="#f5f5f4" opacity=".4" />
                <circle cx={s.x} cy={s.y} r="9" fill="#0a0a0b" stroke="#f5f5f4" strokeWidth="5" />
              </g>
            );
            if (p.kind === "dropoff") return <rect key={i} x={s.x - 9} y={s.y - 9} width="18" height="18" fill="#f5c542" stroke="#0a0a0b" strokeWidth="3" />;
            if (p.kind === "stop") return (
              <g key={i}>
                <circle cx={s.x} cy={s.y} r="11" fill="#f5f5f4" stroke="#0a0a0b" strokeWidth="3" />
                <text x={s.x} y={s.y + 4} textAnchor="middle" fontSize="11" fontWeight="800" fill="#0a0a0b">{p.label || ""}</text>
              </g>
            );
            if (p.kind === "car") return null;
            return <circle key={i} cx={s.x} cy={s.y} r="5" fill="#f5c542" opacity=".85" />;
          })}
          {car && <Car x={car.x} y={car.y} angle={car.angle} />}
        </svg>
      )}
      {pick && <div className="pick-pin" aria-hidden="true"><span /></div>}
      {interactive && (
        <div className="map-controls">
          <button type="button" className="icon-btn" aria-label="Zoom in" onClick={() => zoomBy(1)}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg></button>
          <button type="button" className="icon-btn" aria-label="Zoom out" onClick={() => zoomBy(-1)}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M5 12h14" /></svg></button>
          {manual && !pick && (
            <button type="button" className="icon-btn" aria-label="Show whole trip" title="Show whole trip" onClick={() => setManual(null)}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="7" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></svg></button>
          )}
        </div>
      )}
      <div className="attrib">{tileSource().attrib}</div>
    </div>
  );
}
