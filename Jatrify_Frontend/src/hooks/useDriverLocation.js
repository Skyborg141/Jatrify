import { useEffect, useRef, useState } from "react";
import { api, enc } from "../lib/api";

// While a driver is online, watch the phone's GPS and send the position to the
// server at most every 5 seconds. Riders see it live on their map.
// status: "off" | "asking" | "on" | "denied" | "unsupported"
export default function useDriverLocation(driverEmail, enabled) {
  const [status, setStatus] = useState("off");
  const [position, setPosition] = useState(null);
  const lastSent = useRef(0);

  useEffect(() => {
    if (!enabled) { setStatus("off"); return undefined; }
    if (!navigator.geolocation) { setStatus("unsupported"); return undefined; }
    setStatus("asking");
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const p = { lat: pos.coords.latitude, lng: pos.coords.longitude, heading: Number.isFinite(pos.coords.heading) ? pos.coords.heading : null };
        setPosition(p);
        setStatus("on");
        if (Date.now() - lastSent.current > 5000) {
          lastSent.current = Date.now();
          api(`/driver/${enc(driverEmail)}/location`, { method: "PATCH", body: p }).catch(() => {});
        }
      },
      (err) => setStatus(err.code === 1 ? "denied" : "asking"),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [driverEmail, enabled]);

  return { status, position };
}
