<p align="center"><img src="Jatrify_Frontend/public/Logo/jatrify.png" alt="Jatrify logo" width="88"></p>

<h1 align="center">Jatrify</h1>

<p align="center"><b>Ride-hailing for Dhaka.</b> Book a motorbike, CNG, car or van at a fixed upfront fare, track your driver live, and pay with cash or bKash.</p>

<p align="center">
  <a href="https://jatrify.vercel.app"><b>Live demo → jatrify.vercel.app</b></a>
</p>

<p align="center">
  <img alt="React" src="https://img.shields.io/badge/React_18-20232a?logo=react&logoColor=61dafb">
  <img alt="Vite" src="https://img.shields.io/badge/Vite_5-1a1a1a?logo=vite&logoColor=ffd62e">
  <img alt="Express" src="https://img.shields.io/badge/Express-1a1a1a?logo=express">
  <img alt="MongoDB" src="https://img.shields.io/badge/MongoDB_Atlas-1a1a1a?logo=mongodb&logoColor=47a248">
  <img alt="Firebase Auth" src="https://img.shields.io/badge/Firebase_Auth-1a1a1a?logo=firebase&logoColor=ffca28">
</p>

*Formerly “Taxi Bhai”. Jatrify is a portfolio project: no real rides or payments take place.*

---

## What it does

Jatrify connects four kinds of people:

| Role | What they do |
|---|---|
| **Rider** | Searches any address in Dhaka, adds up to 2 stops, books now or schedules up to 7 days ahead, compares five ride types with upfront fares (busy-time prices shown first), applies promo codes, watches the driver arrive live on the map, chats with the driver, shares a live trip link, uses the Safety button (999 / alert the team), pays cash or bKash, rates and tips. Saves Home, Work and other places. |
| **Driver** | Applies to drive a fleet owner's vehicle. Goes online and shares phone GPS, sees requests closest first with distance to pickup and the rider's rating, accepts, navigates with Google Maps, chats with the rider, starts and completes trips, rates the rider, and tracks earnings and tips. Sends vehicle condition reports. |
| **Fleet owner** | Lists vehicles for approval, reviews driver applications and chooses who drives, removes drivers, and sees trips, earnings per vehicle and condition reports. |
| **Admin** | Approves or rejects vehicles, handles SOS safety alerts, creates and switches off promo codes, and sees platform stats, all users and all rides. |

### Uber-style features

- **Real maps:** address search anywhere in Dhaka ([Photon](https://photon.komoot.io), OpenStreetMap), routes along real roads ([OSRM](https://project-osrm.org)), nearby cars on the map, and live driver location from the driver's phone GPS. No API keys or paid services. If either service is down, popular places and a distance estimate keep booking working.
- **Upfront pricing:** fares are calculated on the server from road distance. If the price rises between seeing it and booking, the rider is asked to confirm the new price.
- **Surge:** fares rise up to 2× in Dhaka rush hours (Sun–Thu 8:00–10:30 and 17:00–20:30) or when requests outnumber free drivers. Shown with a ⚡ badge and an explanation before booking.
- **Stops:** up to 2 stops on the way (৳20 each), routed in order.
- **Scheduled rides:** booked up to 7 days ahead and sent to drivers 10 minutes before pickup. Requests nobody accepts within 20 minutes are cancelled automatically, without charge.
- **Promo codes:** checked on the server (percentage or flat, minimum fare, once per rider, total uses, expiry). Jatrify covers the discount, so drivers still earn the full fare. `WELCOME50` (50% off, up to ৳100, once per rider) and `JATRA20` (৳20 off fares from ৳150) are created automatically on first start.
- **Safety:** in-app chat with quick replies (no phone numbers shared), a share-my-trip page at `/trip/<token>` that shows only first names, vehicle and live progress, and an SOS panel that calls 999 or alerts the admin team with the trip and location.
- **Ratings both ways, and tips.**

### Ride lifecycle

```
requested ──► accepted ──► ongoing ──► completed ──► paid ──► rated
    │             │
    └── cancelled ┘   (rider can cancel until the trip starts;
                       if a driver cancels, the request goes back to other drivers)
```

- Cash rides are marked paid when the driver completes the trip.
- bKash rides ask the rider for the transaction ID (8–12 letters or numbers) after arrival.
- A rider can't book a second ride while one is active or unpaid.
- Accepting is atomic: if two drivers tap Accept at once, only one gets the ride.

### Ride types and fares

| Type | Seats | Base | Per km | Minimum |
|---|---|---|---|---|
| Moto | 1 | ৳30 | ৳12 | ৳50 |
| CNG | 3 | ৳40 | ৳18 | ৳80 |
| Go | 4 | ৳60 | ৳28 | ৳150 |
| Premier | 4 | ৳100 | ৳40 | ৳250 |
| XL | 7 | ৳120 | ৳45 | ৳300 |

Distance is the real road distance (OSRM), or straight-line distance × 1.35 if routing is unavailable. The final fare is `round(max(minimum, base + per-km × km) × surge) + ৳20 per stop`, minus any promo. All prices are calculated on the server (`Jatrify_Backend/pricing.js`), so the price shown is the price charged.

---

## Tech stack

- **Frontend:** React 18, Vite 5, React Router 6, Firebase Authentication (email/password and Google). Plain CSS design system (dark theme, gold accents, DM Sans). The map is a small custom component that draws OpenStreetMap tiles (darkened with CSS) with SVG markers and a route line, so no map library or API key is needed. With an optional free CARTO key it uses CARTO's "Dark Matter" tiles instead.
- **Backend:** Node.js 18+, Express 4, MongoDB driver 6 (MongoDB Atlas in production).
- **Hosting:** Frontend on Vercel, backend on Render, database on MongoDB Atlas.

## Project structure

```
Jatrify/
├── Jatrify_Backend/
│   ├── index.js        # Express API (users, vehicles, applications, rides, reports, stats)
│   ├── db.js           # MongoDB connection, plus an in-memory database for demos/tests
│   ├── seed.js         # Demo accounts, vehicles and past trips (memory mode only)
│   ├── pricing.js      # Fare and distance rules
│   └── data.json       # Dhaka locations and ride types (shared with the frontend)
└── Jatrify_Frontend/
    ├── firebase.config.js
    ├── index.html
    └── src/
        ├── App.jsx                 # Routes
        ├── styles.css              # Design system
        ├── auth/AuthProvider.jsx   # Firebase sign-in + Jatrify profile
        ├── components/             # Layout, MapView, PlaceInput, VehicleArt, Icons, ui
        ├── lib/                    # api client, pricing, formatting, data.json
        └── pages/
            ├── Home.jsx, Ride.jsx, Auth.jsx, NotFound.jsx
            └── dashboard/          # Rider, Driver, Owner and Admin dashboards
```

---

## Run it locally

You need **Node.js 18 or newer**.

### 1. Backend

```bash
cd Jatrify_Backend
npm install
```

**Quick demo (no database needed):**

```bash
# macOS / Linux
USE_MEMORY_DB=1 SEED_DEMO=1 npm start
# Windows PowerShell
$env:USE_MEMORY_DB="1"; $env:SEED_DEMO="1"; npm start
```

This starts the API on `http://localhost:5000` with demo data that resets when the server stops.

**With MongoDB Atlas:** copy `.env.example` to `.env`, put your connection string in `MONGODB_URI`, then run `npm start`. Data is stored in the `jatrify` database (change it with `DB_NAME`).

### 2. Frontend

```bash
cd Jatrify_Frontend
npm install
npm run dev
```

Open `http://localhost:5173`. By default the frontend talks to `http://localhost:5000`. To point it elsewhere, create `.env.local` with `VITE_API_URL=https://your-backend.onrender.com`.

### Demo accounts

The demo seed creates these profiles in the backend:

| Email | Role |
|---|---|
| `rider@jatrify.test` | Rider |
| `driver1@jatrify.test` … `driver5@jatrify.test` | Drivers (Moto, CNG, Go, Premier, XL), already online |
| `owner@jatrify.test` | Fleet owner (owns all demo vehicles, one Go waiting for a driver, one Premier waiting for approval) |
| `admin@jatrify.test` | Admin |

Sign-in goes through Firebase, so to log in as one of them, create the same email under **Firebase console → Authentication → Users → Add user** with any password. The app then loads the matching profile.

---

## Deploy

| Part | Service | Settings |
|---|---|---|
| Database | MongoDB Atlas | Free M0 cluster. Network Access: allow `0.0.0.0/0` so Render can connect. |
| Backend | Render (Web Service) | Root directory `Jatrify_Backend`, build `npm install`, start `npm start`, Auto-Deploy on commit. Environment: `MONGODB_URI` (required), `ADMIN_CODE` (your secret admin code, recommended), `DB_NAME` (default `jatrify`), `OSRM_URL` (own routing server, optional). |
| Frontend | Vercel | Root directory `Jatrify_Frontend`, framework Vite. Environment: `VITE_API_URL` = your Render URL (no trailing slash), `VITE_CARTO_KEY` (optional, free key from [carto.com/basemaps/apikey](https://carto.com/basemaps/apikey) for CARTO dark tiles). `vercel.json` sends every route to `index.html`. |
| Auth | Firebase | Enable Email/Password and Google sign-in. Under Authentication → Settings → Authorized domains, add your Vercel domain. |

Render's free plan sleeps after inactivity, so the first request can take up to a minute. The app shows “Can't reach the Jatrify server. It may be waking up…” while that happens.

### Making an admin

Admins can't sign up as admins. Register normally, then in MongoDB Atlas open `jatrify → users`, find your account and set:

```json
"role": "admin",
"security": "adminTrueForJatrify"
```

`adminTrueForJatrify` is only the fallback for local testing. On a live server, set your own secret `ADMIN_CODE` on Render (Environment) and put that same value in the `security` field instead.

Log out and back in. Without the security field the dashboard shows “Admin access isn't active yet”.

---

## API reference

All request and response bodies are JSON. Errors come back as `{ "error": "message" }` with a matching status code.

<details>
<summary><b>Users</b></summary>

| Method | Path | Notes |
|---|---|---|
| POST | `/users` | `{email, name, role, phone, location, photo}`. Role is `rider`, `driver` or `owner`. Returns the existing profile if one is already set up. |
| GET | `/users/:email` | 404 if there is no profile. Older accounts without a role return `role: null` and are sent to the role picker. |
| PATCH | `/users/:email` | Update `name`, `phone`, `location`, `photo`. |
| GET | `/admin/users?admin=` | Admin only. |
</details>

<details>
<summary><b>Vehicles and driver applications</b></summary>

| Method | Path | Notes |
|---|---|---|
| POST | `/vehicles` | `{ownerEmail, type, model, plate, color, year}`. Starts as `pending`. Plates are unique. |
| GET | `/vehicles?owner=` · `?available=1` · `?admin=&status=` | Owner's fleet, approved vehicles without a driver, or admin review list. |
| PATCH | `/vehicles/:id/review` | `{admin, status: approved\|rejected, note}` |
| PATCH | `/vehicles/:id/unassign` | `{ownerEmail}` removes the driver. |
| DELETE | `/vehicles/:id?owner=` | |
| POST | `/applications` | `{driverEmail, vehicleId, licenseNo, experienceYears, note}` |
| GET | `/applications?driver=` · `?owner=` | |
| PATCH | `/applications/:id` | `{ownerEmail, status}`. Approving assigns the driver and closes their other applications. |
| DELETE | `/applications/:id?driver=` | Withdraw. |
</details>

<details>
<summary><b>Drivers, rides and reports</b></summary>

| Method | Path | Notes |
|---|---|---|
| GET | `/driver/:email` | `{online, vehicle, activeRide}` |
| PATCH | `/driver/:email/online` | `{online: true\|false}` |
| GET | `/driver/:email/requests` | Open requests matching the driver's vehicle type. |
| POST | `/quote` | `{pickup, dropoff, stops, scheduledFor}` (places are `{name, area, lat, lng}`). Returns road distance, route line, and each ride type's fare, surge and free drivers. `GET /quote?from=&to=` accepts built-in place ids. |
| POST | `/rides` | `{riderEmail, pickup, dropoff, stops, type, paymentMethod, promoCode, expectedFare, scheduledFor}`. 409 with `code: "price_changed"` if the fare went up. |
| GET | `/drivers/nearby?lat=&lng=` | Free online drivers within 6 km (positions rounded to ~100 m). |
| PATCH | `/driver/:email/location` | `{lat, lng, heading}` from the driver's phone. |
| GET/POST | `/rides/:id/messages` | In-trip chat (`?email=` / `{email, text}`), open while a driver is assigned. |
| POST | `/rides/:id/sos` | `{email, note, lat, lng}` creates a safety alert. `GET /incidents?admin=`, `PATCH /incidents/:id` to resolve. |
| GET | `/share/:token` | Public trip status for share links (no emails or phone numbers). |
| PATCH | `/rides/:id/rate-rider` | `{driverEmail, rating}` |
| GET | `/promos/check?code=&rider=&fare=` | Validates a code. Admin: `GET /promos?admin=`, `POST /promos`, `PATCH /promos/:id`. |
| PUT | `/users/:email/places` | `{places: [{label, name, area, lat, lng}]}`, up to 6 saved places. |
| GET | `/rides/active?rider=` · `?driver=` | |
| GET | `/rides?rider=` · `driver=` · `owner=` · `admin=` | Trip history. |
| GET | `/rides/:id` | |
| PATCH | `/rides/:id/accept` · `/start` · `/complete` | `{driverEmail}` |
| PATCH | `/rides/:id/cancel` | `{email}` (rider or driver) |
| PATCH | `/rides/:id/pay` | `{riderEmail, transactionId}` for bKash |
| PATCH | `/rides/:id/rate` | `{riderEmail, rating: 1-5, comment, tip}` |
| POST | `/reports` | `{driverEmail, condition: good\|service\|damaged, fuel, odometer, note}` |
| GET | `/reports?owner=` · `?driver=` | |
</details>

<details>
<summary><b>Stats</b></summary>

`GET /stats/public`, `/stats/rider/:email`, `/stats/driver/:email`, `/stats/owner/:email`, `/stats/admin?admin=`
</details>

---

## Known limitations

- The API identifies people by the email they send; it doesn't verify Firebase ID tokens on the server. Fine for a demo, not for real money.
- bKash payment is a demo: any 8–12 character transaction ID is accepted. Tips are recorded but paid to the driver directly.
- Live tracking needs the driver to keep the Drive page open with location allowed. Without GPS, the car's position is estimated from the trip timings.
- Photon and OSRM are free public services with fair-use limits. For heavy traffic, host your own or switch to a paid provider (set `OSRM_URL` on the backend).
- No push notifications, SMS, in-app calling or native mobile apps. The web app works on phones in the browser.

## Credits

Map tiles and data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (optionally styled by [CARTO](https://carto.com/attributions)). Address search by [Photon](https://photon.komoot.io), routes by [OSRM](https://project-osrm.org), both using OpenStreetMap data.

Developed by [Shouvik Banerjee Argha](https://github.com/Skyborg141). Licensed under the MIT License (see `LICENSE`).
