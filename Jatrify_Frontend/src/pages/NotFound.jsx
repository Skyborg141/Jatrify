import { Link } from "react-router-dom";
import VehicleArt from "../components/VehicleArt";
import useTitle from "../hooks/useTitle";
import { t } from "../lib/i18n";

export default function NotFound() {
  useTitle(t("Page not found"));
  return (
    <div className="container center" style={{ padding: "80px 20px", maxWidth: 560 }}>
      <div style={{ maxWidth: 260, margin: "0 auto 24px" }}><VehicleArt type="cng" /></div>
      <h1 style={{ fontSize: 40, fontWeight: 800 }}>{t("Wrong turn")}</h1>
      <p className="muted" style={{ margin: "10px 0 24px" }}>{t("We couldn't find that page. Let's get you back on the road.")}</p>
      <div className="row" style={{ justifyContent: "center" }}>
        <Link to="/" className="btn btn-white">{t("Go home")}</Link>
        <Link to="/ride" className="btn btn-gold">{t("Book a ride")}</Link>
      </div>
    </div>
  );
}
