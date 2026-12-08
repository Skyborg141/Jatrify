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
| **Rider** | Books a ride, an hourly rental (2, 4 or 8 hours) or a parcel delivery; can book for someone else, set ride preferences and ask for a woman driver. Searches any address in Dhaka or drops a pin on the map, picks from recent and saved places, adds up to 2 stops, books now or schedules up to 7 days ahead, compares five ride types with upfront fares (busy-time prices shown first), applies promo codes and Jatrify credit, watches the driver arrive live on the map, chats with the driver, shares a live trip link, uses the Safety button (999 / alert the team), splits a bKash fare with friends, pays cash or bKash, rates and tips, gets emailed receipts, and asks for help (lost items, payment problems). Invites friends with a referral code. Books intercity trips, joins Jatrify Plus, redeems gift cards, adds a tip later, gives drivers compliments, and pays through a family or business account. |
| **Driver** | Starts each trip with the rider's 4-digit PIN, can queue the next request near a drop-off, filter trips toward a destination, see busy areas on a map, and calls riders in the app. Uploads a licence photo (with expiry date) and applies to drive a fleet owner's vehicle. Goes online and shares phone GPS, sees requests closest first, accepts, navigates with Google Maps, taps "I've arrived" (the rider sees a waiting timer), marks no-shows, chats with the rider, starts and completes trips, rates the rider, and sees earnings after commission, bonuses, compliment badges, payouts and what's still owed. |
| **Fleet owner** | Lists vehicles (with a registration paper photo) for approval, reviews driver applications with the driver's licence photo (approval waits until Jatrify has verified the licence), removes drivers, and sees trips, earnings per vehicle and condition reports. |
| **Admin** | Watches a live map of all drivers and trips, refunds riders as Jatrify credit from support requests, approves or rejects vehicles, handles SOS and RideCheck alerts and support requests, suspends accounts, records driver payouts, verifies driver licences, creates driver bonuses and gift cards, manages promo codes, and sees why trips get cancelled, Plus members, 14-day charts, commission, all users and all rides. |

### Uber-style features

- **Real maps:** address search anywhere in Dhaka ([Photon](https://photon.komoot.io), OpenStreetMap), routes along real roads ([OSRM](https://project-osrm.org)), nearby cars on the map, and live driver location from the driver's phone GPS. No API keys or paid services. If either service is down, popular places and a distance estimate keep booking working.
- **Upfront pricing:** fares are calculated on the server from road distance. If the price rises between seeing it and booking, the rider is asked to confirm the new price.
- **Surge:** fares rise up to 2× in Dhaka rush hours (Sun–Thu 8:00–10:30 and 17:00–20:30) or when requests outnumber free drivers. Shown with a ⚡ badge and an explanation before booking.
- **Stops:** up to 2 stops on the way (৳20 each), routed in order.
- **Scheduled rides:** booked up to 7 days ahead and sent to drivers 10 minutes before pickup. Requests nobody accepts within 20 minutes are cancelled automatically, without charge.
- **Promo codes:** checked on the server (percentage or flat, minimum fare, once per rider, total uses, expiry). Jatrify covers the discount, so drivers still earn the full fare. `WELCOME50` (50% off, up to ৳100, once per rider) and `JATRA20` (৳20 off fares from ৳150) are created automatically on first start.
- **Safety:** in-app chat with quick replies (no phone numbers shared), a share-my-trip page at `/trip/<token>` that shows only first names, vehicle and live progress, and an SOS panel that calls 999 or alerts the admin team with the trip and location.
- **Ratings both ways, and tips.**
- **Accounts:** sign in with Google or email, email verification (needed before booking, driving or adding vehicles), "Forgot password?" reset emails, show/hide password, and change or add a password from Profile. The server checks every request's Firebase login token, so nobody can act as someone else.
- **Waiting and cancellation fees:** the driver waits 5 minutes free after arriving, then ৳3 a minute (up to ৳60). Cancelling is free until 3 minutes after a driver accepts, then ৳30, or ৳50 once the driver has arrived. A driver can mark a no-show after 5 minutes (৳50). Fees go to the driver and are added to the rider's next trip.
- **Wallet, referrals and split fare:** Jatrify credit comes off the next fares automatically. A referral code gives a new rider ৳50 and the friend who invited them ৳50 after the first trip. bKash fares can be split with up to 3 other Jatrify users, who each pay their share.
- **Notifications:** a bell with unread alerts in the app, and phone notifications (Web Push) for new requests, driver found or arrived, chat messages, split invites, support replies and payouts. No Firebase Cloud Messaging or paid service needed.
- **Installable app:** Jatrify can be added to a phone's home screen and opens full-screen (Progressive Web App).
- **Bangla:** every screen (rider, driver, fleet owner and admin) switches between English and বাংলা (EN | বাং in the top bar).
- **Light mode:** a sun/moon button in the top bar (and in Profile) switches between dark and light. The choice is saved on the device, and the English map switches to Esri's Light Gray tiles.
- **Help and support:** FAQ plus support requests linked to a trip; admins answer from a Support inbox.
- **Driver payouts:** drivers keep fares minus a commission (20% by default, never on tips). Admins see what each driver is owed and record payouts.
- **Emailed receipts:** sent through [Resend](https://resend.com) when `RESEND_API_KEY` is set.
- **Trip PIN:** every trip gets a 4-digit PIN that only the rider sees. The driver must enter it to start, so riders can't get into the wrong car.
- **RideCheck:** if the car stops for 8 minutes or goes more than 1 km off the planned road route, the rider is asked "Is everything OK?". "Get help" alerts the admin safety team.
- **Trusted contacts:** up to 3 people per rider. Contacts with an email are sent the live trip link automatically once a driver accepts; phone-only contacts get a one-tap WhatsApp message.
- **Woman driver option:** riders who set their gender to female can ask for a woman driver.
- **Book for someone else, hourly rentals and parcels:** passenger name and phone go to the driver; rentals cost a fixed price per hour (extra time by the minute, 25% more); parcels go by Moto or Go with receiver details.
- **Ride preferences:** quiet ride, AC on, extra luggage, travelling with a pet.
- **Favourite and blocked drivers:** after rating, riders can save a driver as a favourite (their requests go to favourites first for 20 seconds) or never be matched with them again.
- **Driver tools:** destination filter, a busy-areas heat map, accepting the next trip near the current drop-off, a 12-hour daily driving limit, and a weekly earnings chart with cancellation rate.
- **In-app calls:** rider and driver can call each other through the browser (WebRTC) without sharing phone numbers. On some mobile networks a direct connection isn't possible; the app then suggests chat or a normal call.
- **Document expiry:** licences and registration papers are uploaded with their expiry date. Owners and drivers are reminded 30 days before, and expired documents stop the driver going online.
- **Admin live map and refunds.**
- **Intercity trips:** fixed prices from Dhaka to Chattogram, Sylhet, Cox's Bazar, Rajshahi, Khulna, Mymensingh and Cumilla in Go, Premier or XL, booked at least 2 hours ahead. Tolls are included.
- **Expressway tolls:** when the road route uses the Dhaka Elevated Expressway, car fares include the ৳80 toll (Moto and CNG aren't allowed on it and take normal roads). Riders can tick "Avoid toll roads". Drivers keep the whole toll; no commission is taken on it.
- **Jatrify Plus:** ৳299 for 30 days (demo bKash payment). Members never pay busy-time prices and get 10% off every trip (up to ৳50). Jatrify pays drivers the difference, so they still earn the full fare.
- **Family and business accounts:** an owner invites existing Jatrify users. Family members can have a monthly limit, and the owner gets a notification with the live trip link when they ride. Business trips carry a purpose note, and the owner can download a monthly CSV report. Trips go on one bill that the owner pays with bKash (demo).
- **Gift cards:** admins create codes (e.g. `GIFT-AB12-CD34` or their own) worth ৳10–5,000 with a number of uses and an expiry date. Riders redeem them in Profile → Wallet for Jatrify credit.
- **Driver bonuses:** admins set challenges such as "10 trips in 7 days → ৳300", optionally for certain ride types. Drivers see their progress under Earnings, and the bonus is added to their payout automatically.
- **Compliments and badges:** after a 4 or 5 star trip riders can pick compliments (great conversation, clean car, safe driving and more). Drivers' top compliments show as badges to riders.
- **Cancellation reasons:** riders and drivers pick a reason when they cancel. The admin overview shows why trips were cancelled in the last 30 days.
- **Tip later:** riders can add a tip from My trips for 7 days after a paid trip.
- **Licence checks:** every new licence photo waits for an admin to verify it (Admin → Licences). Fleet owners can only approve a driver whose licence is verified, and a rejected licence stops the driver going online until they upload a new one.

### Ride lifecycle

```
requested ──► accepted ──► arrived ──► (PIN) ongoing ──► completed ──► paid ──► rated
    │             │            │
    └── cancelled ┘────────────┘   (rider can cancel until the trip starts, with a fee
                                    after 3 minutes; if a driver cancels, the request
                                    goes back to other drivers; after 5 minutes of
                                    waiting the driver can mark a no-show)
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

- **Frontend:** React 18, Vite 5, React Router 6, Firebase Authentication (email/password and Google), a service worker for install and Web Push, and a small built-in English/Bangla translation layer. Plain CSS design system (dark and light themes, gold accents, DM Sans). The map is a small custom component that draws map tiles with SVG markers and a route line, so no map library is needed. Map labels follow the app language: Bangla mode uses OpenStreetMap tiles (darkened with CSS in dark mode), and English mode uses Esri's Dark Gray or Light Gray tiles with English labels when a free Esri key is set.
- **Backend:** Node.js 18+, Express 4, MongoDB driver 6 (MongoDB Atlas in production). Firebase login tokens and Web Push signatures use Node's built-in `crypto`, so no extra packages.
- **Hosting:** Frontend on Vercel, backend on Render, database on MongoDB Atlas.

## Project structure

```
Jatrify/
├── Jatrify_Backend/
│   ├── index.js        # Express API (users, vehicles, applications, rides, reports, stats)
│   ├── auth.js         # Checks Firebase login tokens
│   ├── notify.js       # In-app notifications and Web Push
│   ├── receipts.js     # Emailed receipts (Resend)
│   ├── db.js           # MongoDB connection, plus an in-memory database for demos/tests
│   ├── seed.js         # Demo accounts, vehicles and past trips (memory mode only)
│   ├── pricing.js      # Fare and distance rules
│   └── data.json       # Dhaka locations and ride types (shared with the frontend)
└── Jatrify_Frontend/
    ├── firebase.config.js
    ├── index.html
    ├── public/             # manifest, service worker (sw.js), app icons
    └── src/
        ├── App.jsx                 # Routes
        ├── styles.css              # Design system
        ├── auth/AuthProvider.jsx   # Firebase sign-in + Jatrify profile
        ├── components/             # Layout, MapView, PlaceInput, VehicleArt, Icons, ui
        ├── lib/                    # api client, pricing, formatting, i18n + bn.js (Bangla), push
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

This starts the API on `http://localhost:5000` with demo data that resets when the server stops. Log in through the frontend as usual: the server checks your real Firebase login, so you need an internet connection.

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
| Backend | Render (Web Service) | Root directory `Jatrify_Backend`, build `npm install`, start `npm start`, Auto-Deploy on commit. Environment: see the table below. |
| Frontend | Vercel | Root directory `Jatrify_Frontend`, framework Vite. Environment: `VITE_API_URL` = your Render URL (no trailing slash), `VITE_ESRI_KEY` (recommended: a free [ArcGIS Location Platform](https://location.arcgis.com) API key with the *Static basemap tiles* privilege, 2 million tiles a month free. It gives the map English labels in English mode. Add it as a **Config** variable, not Secret, because the browser uses it. Bangla mode always uses OpenStreetMap's Bangla names). `vercel.json` sends every route to `index.html`. |
| Auth | Firebase | Enable Email/Password and Google sign-in. Under Authentication → Settings → Authorized domains, add your Vercel domain. |

**Backend environment variables**

| Name | Needed? | What it does |
|---|---|---|
| `MONGODB_URI` | Required | Atlas connection string. |
| `ADMIN_CODE` | Recommended | Your secret admin code (see *Making an admin*). |
| `COMMISSION_PCT` | Optional | Jatrify's share of each fare, 0–50. Default `20`. |
| `RESEND_API_KEY` | Optional | Turns on emailed receipts. Free key from [resend.com](https://resend.com). Without a verified domain, Resend only delivers to your own Resend account email. |
| `RECEIPT_FROM` | Optional | Sender, e.g. `Jatrify <receipts@yourdomain.com>` once your domain is verified. |
| `VAPID_CONTACT` | Optional | Contact for push services, e.g. `mailto:you@example.com`. Push keys are created automatically and saved in the database. |
| `FIREBASE_PROJECT_ID` | Optional | Default `jatrify`. Change only if you use another Firebase project. |
| `DB_NAME`, `OSRM_URL` | Optional | Database name (default `jatrify`) and your own routing server. |
| `APP_URL` | Optional | Your website address, used in links emailed to trusted contacts. Default `https://jatrify.vercel.app`. |
| `MAX_ONLINE_MINUTES`, `RIDECHECK_STOP_MIN` | Optional | Daily driving limit (default 720) and how long a car may stand still before RideCheck asks (default 8). |

**Updating a live site:** the backend now rejects requests without a login token, so deploy the **frontend first**, wait for Vercel to finish, then deploy the backend.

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
| POST | `/users` | `{email, name, role, phone, location, photo, referralCode}`. Role is `rider`, `driver` or `owner`. Returns the existing profile if one is already set up. |
| GET | `/referrals/check?code=` | Public. 404 if the code doesn't exist. |
| PATCH | `/users/:email/referral` | `{code}`: use a friend's code before your first trip. |
| GET | `/users/:email` | 404 if there is no profile. Older accounts without a role return `role: null` and are sent to the role picker. |
| PATCH | `/users/:email` | Update `name`, `phone`, `location`, `photo`. |
| GET | `/admin/users?admin=` | Admin only. |
| PATCH | `/admin/users/:email/suspend` | `{admin, suspended, reason}` |
</details>

<details>
<summary><b>Login tokens</b></summary>

Every request except public ones (`/quote`, `/drivers/nearby`, `/share/:token`, `/promos/check`, `/referrals/check`, `/stats/public`, `/push/key`) needs `Authorization: Bearer <Firebase ID token>`. The email in the body, query or path (`riderEmail`, `driverEmail`, `ownerEmail`, `email`, `admin`, …) must be the logged-in user's own. Suspended accounts can only read and contact support.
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
| POST | `/rides` | Also accepts `mode` (`ride`, `rental` with `hours`, `parcel` with `parcel: {recipientName, recipientPhone, item, size}`), `passenger: {name, phone}`, `prefs`, `womenOnly`. |
| POST | `/rides` (basics) | `{riderEmail, pickup, dropoff, stops, type, paymentMethod, promoCode, expectedFare, scheduledFor}`. 409 with `code: "price_changed"` if the fare went up. |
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
| PATCH | `/rides/:id/accept` · `/arrived` · `/start` · `/complete` · `/no-show` | `{driverEmail}`. Start needs `{pin}` and adds any waiting fee; no-show needs 5 minutes of waiting. A driver finishing a trip may accept one request starting within 3 km of the drop-off (it's `queued` until then). |
| PATCH | `/rides/:id/check` | `{email, ok}`: the rider answers a RideCheck. `ok: false` raises a safety alert. |
| POST / GET | `/rides/:id/call` | Call signalling between rider and driver: `{email, kind: offer\|answer\|ice\|end\|decline, data}`; `GET ?email=&after=` returns new messages. |
| PATCH | `/rides/:id/cancel` | `{email}` (rider or driver). Applies the rider's cancellation fee when due. |
| PATCH | `/rides/:id/pay` | `{transactionId}` for bKash, by the rider or a split partner. |
| POST | `/rides/:id/split` | `{riderEmail, inviteEmail}` (bKash rides, up to 3 people). `PATCH /rides/:id/split {email, accept}` answers; `GET /splits?email=` lists invites. |
| PATCH | `/rides/:id/rate` | `{riderEmail, rating: 1-5, comment, tip}` |
| POST | `/reports` | `{driverEmail, condition: good\|service\|damaged, fuel, odometer, note}` |
| GET | `/reports?owner=` · `?driver=` | |
| POST | `/documents` | `{email, kind: licence\|registration, data}` (a JPEG data URL, shrunk in the browser). `GET /documents/:id` for the uploader, admins, or an owner the driver applied to. |
</details>

<details>
<summary><b>Notifications, support and payouts</b></summary>

| Method | Path | Notes |
|---|---|---|
| GET | `/notifications?email=` | `{unread, items}`. `PATCH /notifications/read {email}` marks all read. |
| GET | `/push/key` | Public Web Push key. `POST /push/subscribe {email, subscription}`, `POST /push/unsubscribe`. |
| POST | `/tickets` | `{email, category, rideId, message}`. `GET /tickets?email=` or `?admin=&status=`, `POST /tickets/:id/reply {email, text}`, `PATCH /tickets/:id {email, status: closed}`. |
| GET | `/admin/charts?admin=&days=14` | Daily trips, fares, sign-ups and cancellations. |
| GET | `/admin/live?admin=` | Online drivers and active trips for the live map. |
| POST | `/admin/refund` | `{admin, payee, amount, note, ticketId}` adds Jatrify credit and notes it on the support request. |
| GET / POST | `/users/:email/drivers` | Favourite and blocked drivers: `{target, list: favourite\|blocked, on}`. |
| PATCH | `/driver/:email/destination` | `{place}` or `{place: null}`: destination filter. `GET /drivers/heatmap?driver=` returns busy areas. |
| PATCH | `/vehicles/:id/registration` | `{ownerEmail, registrationDocId}`: renewed papers. `POST /documents` needs `expiresAt` (YYYY-MM-DD). |
| GET | `/admin/payouts?admin=` | What each driver earned, the commission, and what's owed. `POST /admin/payouts {admin, payee, amount, note}` records a payout; `GET /payouts?driver=`. |
</details>

<details>
<summary><b>Plus, family and business, gifts, bonuses, licences</b></summary>

| Method | Path | Notes |
|---|---|---|
| GET | `/intercity` | Public. Cities with distance, hours and the lowest price. Book with `POST /rides` and `mode: "intercity", city, scheduledFor` (2+ hours ahead). |
| GET | `/plus?email=` | Price, whether Plus is active, until when, and how much it has saved. `POST /plus/join {email, transactionId}` adds 30 days. |
| GET | `/groups?email=` | Family and business accounts the user owns or belongs to. `POST /groups {email, type: family\|business, name}`. |
| POST | `/groups/:id/invite` | `{email, member, limit}`. Then `PATCH /groups/:id/respond {email, accept}`, `PATCH /groups/:id/members {email, member, limit, remove}`, `POST /groups/:id/leave {email}`. |
| POST | `/groups/:id/settle` | `{email, transactionId}` pays the bill. `GET /groups/:id/report?email=&month=YYYY-MM` lists the month's trips. Book on an account with `POST /rides` and `paymentMethod: "group", groupId, tripNote`. |
| POST | `/gifts/redeem` | `{email, code}` adds the gift card's value as credit. Admin: `GET/POST /admin/gifts`, `PATCH /admin/gifts/:id` switches a card off. |
| GET | `/quests?driver=` | A driver's bonus challenges and progress. Admin: `GET/POST /admin/quests {admin, title, target, reward, days, types}`, `PATCH /admin/quests/:id` ends one. |
| GET | `/admin/licences?admin=&status=` | `pending`, `verified` or `rejected`. `PATCH /admin/licences/:email {admin, status, reason}`. |
| GET | `/admin/cancellations?admin=&days=30` | Cancellation reasons counted for riders and drivers. |
| PATCH | `/rides/:id/tip` | `{riderEmail, tip}`: once, ৳10–1,000, within 7 days of a paid trip. Cancelling takes `{reason}`; rating takes `{compliments: []}`. |
</details>

<details>
<summary><b>Stats</b></summary>

`GET /stats/public`, `/stats/rider/:email`, `/stats/driver/:email`, `/stats/owner/:email`, `/stats/admin?admin=`
</details>

---

## Known limitations

- bKash payment is a demo: any 8–12 character transaction ID is accepted (trips, Jatrify Plus and family/business bills), and payouts are recorded by hand. Gift cards are given out by the admin; there is no online gift card shop. Tips are recorded but paid to the driver directly.
- Live tracking needs the driver to keep the Drive page open with location allowed. Without GPS, the car's position is estimated from the trip timings.
- Photon and OSRM are free public services with fair-use limits. For heavy traffic, host your own or switch to a paid provider (set `OSRM_URL` on the backend).
- No SMS, phone-number masking through the mobile network, shared (pool) rides, live traffic data or native app-store apps; these need paid services. In-app calls use free STUN servers only, so a few mobile networks can't connect them. The web app installs on phones and sends push notifications. On iPhone, push works only after adding Jatrify to the home screen (iOS 16.4 or newer).
- Document photos are stored in MongoDB (each under ~450 KB). For many drivers, move them to a file store.

## Credits

Map tiles and data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors; English-mode tiles © Esri, TomTom, Garmin and OpenStreetMap contributors. Address search by [Photon](https://photon.komoot.io), routes by [OSRM](https://project-osrm.org), both using OpenStreetMap data.

Developed by [Shouvik Banerjee Argha](https://github.com/Skyborg141). Licensed under the MIT License (see `LICENSE`).
