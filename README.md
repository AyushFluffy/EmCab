
# EmCab — Emergency Ambulance Service

A ride-hailing-style emergency transport app: citizens book a First-Aid Bike or an ambulance, track the assigned driver live, and receive an invoice and treatment summary. Dogs and cats get their own services: a Pet Auto for vet visits and a Pet Ambulance for emergencies. Drivers sign up with their vehicle type; admins run operations from a dashboard.

**Stack:** React 19 + Vite (frontend) · Node.js + Express 5 + Socket.IO (backend) · MySQL 8.

```
emcab/
├── documentation/   PRD, design, DB, API and UI docs
├── database/        schema.sql, seed.sql (service categories only)
├── backend/         Express API, matching engine, realtime, scripts, e2e test
└── frontend/        React SPA (citizen, driver and admin views)
```

## 1. Prerequisites
- Node.js 20+ (tested on 24)
- MySQL 8+ running locally (`brew services start mysql`, or any MySQL server)

## 2. Database
```bash
cd backend
cp .env.example .env          # then edit DB_* and JWT_SECRET
npm install
npm run db:init               # creates DB "emcab", all tables, and the 6 service categories
```
You can also load the scripts manually: `mysql -u root -p < database/schema.sql && mysql -u root -p < database/seed.sql`.

### backend/.env
| Variable | Meaning |
|---|---|
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | MySQL connection |
| `JWT_SECRET` | **Required.** Long random string: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `CORS_ORIGIN` | Frontend origin(s), default `http://localhost:5173` |
| `OFFER_TIMEOUT_SEC` | Seconds a driver has to accept (default 30) |
| `SEARCH_TIMEOUT_SEC` | Seconds before a booking becomes "no driver" (default 300) |
| `MATCH_RADIUS_KM`, `LOCATION_FRESH_SEC` | Matching radius and how recent a driver's GPS must be |
| `HOSPITAL_TRANSFER_FEE`, `TRANSFER_WINDOW_MIN` | ₹2000 flat "Take me to hospital" fee, offered for 120 min after first aid |
| `SERVICE_CHANGE_FEE`, `NIGHT_MULTIPLIER` | ₹1000 change fee, 1.2× night (22:00–06:00) |

## 3. Admin account
Admins cannot sign up publicly. Create one from the CLI:
```bash
cd backend
npm run create-admin -- --name "Ops Desk" --email ops@yourdomain.com --phone 9876543210 --password 'choose-a-strong-one'
# or promote an existing user:
npm run create-admin -- --promote someone@example.com
```
Log in at `/login` with that email; admins land on `/admin`.

## 4. Run (development)
```bash
cd backend && npm start                # API + WebSocket on http://localhost:4000
cd frontend && npm install && npm run dev   # UI on http://localhost:5173 (proxies /api and /socket.io)
```

### frontend/.env
| Variable | Meaning |
|---|---|
| `VITE_GOOGLE_MAPS_API_KEY` | Google Maps JavaScript API key. Leave empty to use the OpenStreetMap (Leaflet) fallback — everything works either way. |
| `VITE_API_URL` | Only if the API is on another origin. Leave empty normally. |

## 5. Run (production)
```bash
cd frontend && npm run build     # creates frontend/dist
cd ../backend && npm start       # serves the API *and* frontend/dist on :4000
```
Browsers only allow GPS on **HTTPS** (or `localhost`), so put the app behind TLS in production.

### Phone apps (Android and iPhone)
The apps show the same screens as the website, packaged with [Capacitor](https://capacitorjs.com), and use the phone's own GPS, Back button and share sheet. They need a running EmCab server: on first start the app asks for its address. `./run.sh` prints the one to use when the phone and the computer are on the same Wi-Fi.

**Android** needs Java 21 and the Android SDK (platform 37.0, build tools 37.0.0). Put `sdk.dir=/path/to/android/sdk` in `frontend/android/local.properties`, then:
```bash
cd frontend && npm run app:android   # makes android/app/build/outputs/apk/debug/app-debug.apk
```
**iPhone** needs a Mac with Xcode:
```bash
cd frontend && npm run app:sync && npx cap open ios   # choose your Team and iPhone, then press Run
```
To build an app that already knows its server, set `VITE_API_URL=https://your-server` in `frontend/.env` first. The apps also allow plain `http` so they can reach a computer on your Wi-Fi; use `https` for a hosted server. App stores need a signed release build, which is not set up here.

## 6. How to use it
1. **Driver** → `/driver/register` → choose vehicle type (or an existing citizen clicks **Become a driver**) → Drive tab → allow location (or tap the map to set position) → toggle **Online**.
2. Use a **private/incognito window** for the second account — tabs in one browser share a single login.
3. **Citizen** → sign up → Book: Auto (GPS) or Manual pin, optional hospital pin → choose service → Book.
4. The nearest online driver of that category gets a 30 s offer (tone + card). Accept → citizen sees name, phone, vehicle, live position and ETA.
5. Driver: Arrived → Patient on board → Complete with treatment report → invoice generated; citizen sees invoice, treatment summary and a good-luck message.
6. Citizen can **change service** (+₹1000, re-matches) or **cancel** before pickup. Users with a driver profile switch Citizen ⇄ Driver in the top bar.

## 7. Tests
End-to-end API test (real MySQL, real sockets; creates uniquely-named test users each run):
```bash
cd backend
OFFER_TIMEOUT_SEC=6 npm start            # terminal 1 (short timeout so the test runs quickly)
ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run test:e2e    # terminal 2
```
It covers 39 scenarios: auth, driver sign-up, GPS-before-online, estimates in price bands, nearest-driver matching, reject → next driver, offer timeout, accept races, live location streaming, change service, state machine, completion/invoice/report, first-aid bike and hospital transfer, SOS, the Bengaluru hospital list, pet services, vet clinics and pet profiles, first-aid chat, profile (details, photo, medical card, password), forgot/reset password, blood donors, payments (card, netbanking, UPI), driver payouts and bank accounts, history, cancellation, phone app access, role switching, authorization and admin pricing.

`npm run test:medicines` covers medicine delivery in 12 scenarios. Start the server with `MED_RESPONSE_SEC=4 MED_QUOTE_SEC=6`, and use the same admin variables.

`npm run test:assistant` checks the AI chat against a stand-in API (no key or database needed).

### Profile (citizen, driver and admin)
Tap your photo or initials in the top bar to open **/profile**:
- Profile photo: cropped and shrunk to 320×320 in the browser, stored in MySQL (max 300 KB), shown in the top bar and to citizens on the driver card.
- Ride totals and the last 5 rides (citizens), or trips, earnings this week, SOS calls and distance (drivers). Admins also see platform totals and the latest bookings.
- Edit name and phone, change password, and see vehicle details (drivers).
- **Medical card** (blood group, allergies, conditions) and **emergency contact**: optional. The crew sees them only while a trip is active. The citizen gets a "Call <contact>" button during SOS and active trips.

### Hospitals (Bengaluru)
The app's hospitals are the **1,025 Bengaluru hospitals** from `Bangalore_Hospitals.xlsx`, saved as `database/hospitals.json` and loaded into the `hospitals` table by `npm run db:init` (each run replaces the list).
- **Look:** light and dark mode (button in the top bar; follows the device until someone chooses, and printed invoices are always light). Each service has its own drawing, all to one scale, in `frontend/src/lib/vehicles.js`: a motorbike with a rider, a mini van, a mid-size ambulance, a full-scale ambulance, a pet auto-rickshaw and a pet van. On the map they face the way they travel, turn their wheels while moving and flash their lights during a trip. Phones get a tab bar at the bottom.
- **Booking:** the Hospital field suggests the best hospital near the pickup and can be changed: the nearest suitable ones are listed, with search by name, area or pincode. You can still pin any other place on the map, or choose no hospital.
- **SOS and "Take me to hospital"** head for the best hospital near the patient automatically.
- **Demo cases** go to one of the 3 best real hospitals near the pickup.
- "Best" means nearest, with hospitals that list emergency care preferred when they are about as close. Hospitals marked "No" for emergency, or only eye, dental, Ayurveda/homeopathy, skin, mental-health or similar care, are never suggested for an ambulance but can still be found by search. Suggestions are only made within 30 km, since the list covers Bengaluru only.

### Pets (dogs and cats)
On the booking page, **For a pet** switches to two services that carry a pet and its owner to a vet clinic:
- **Pet Auto**: an auto-rickshaw for vaccinations, check-ups and mildly sick pets, ₹120–800 (₹60 + ₹18/km + ₹1/min).
- **Pet Ambulance**: a van with oxygen and a pet stretcher for hurt or very sick pets, ₹800–3,000 (₹600 + ₹30/km + ₹4/min).

These prices are our own starting values; change them in **Admin → Pricing**. The owner chooses dog, cat or other, and can add a name and notes. Drivers sign up for either service like any other.
- **Pet profiles:** owners save up to 10 pets at **/pets** (linked from Profile): photo, breed, gender, birth year, weight, last yearly vaccination, allergies, conditions and handling notes. A saved pet is picked with one tap when booking. The driver sees the profile from the request until the trip ends (an admin viewing that trip can too); other users cannot open it. The page shows a reminder when the last vaccination was over a year ago. Deleting a pet keeps past trips.
- **Vet clinics:** 43 real Bengaluru clinics in `database/vets.json`, from OpenStreetMap (© OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright), fetched 22 December 2026). Most entries have no phone number or opening hours, so check before travelling. The two marked open 24 hours are preferred when they are about as close. Clinics never appear in the hospital list, and hospitals never appear for pets.
- **People come first:** SOS never sends a pet vehicle, and a pet trip in progress does not stop the same person booking an ambulance or using SOS. Pet trips can't be switched to a human ambulance or the other way round.
- The owner's medical card is not shown to pet drivers, and blood requests are not offered on pet trips. The first-aid chat covers people; for a hurt pet it gives safe handling steps, says to call a vet and offers a Pet Ambulance.

### Medicine delivery
Patients open **/medicines**, upload a photo of a prescription and pin their address. The nearest open pharmacy within 3 km checks it and sends a price. When the patient accepts, a **15-minute** clock starts; the pharmacy packs the order and sends its own rider, who finishes the delivery with a 4-digit code from the patient's app. 15 minutes is a target the app measures, not something software can guarantee.
- **Add a pharmacy:** it signs up as a normal user, then an admin checks its drug licence and adds it in **Admin → Pharmacies**. It gets a **Pharmacy** page where it opens its counter and handles orders. No pharmacies are included.
- **One pharmacy at a time** can see a prescription. If it has no stock or doesn't answer in 3 minutes, the next nearest gets it and the first loses access. The photo needs a login and is never public. It stays in the database after the order.
- The pharmacist must confirm the prescription was checked before sending a price, and can refuse it with a reason. A price not accepted in 10 minutes expires.
- Patients pay the pharmacy's rider by cash or UPI; EmCab takes no money. Ambulance drivers are never used for deliveries.
- The delivery fee (₹30) is our own starting value. Change it, the target, the distance and the waiting times with the `MED_...` settings in `backend/.env`.
- Selling medicines online is regulated in India. Get legal advice and use only licensed pharmacies before offering this to the public.

### Driver payouts (admin)
Drivers keep **70%** of every completed trip's fare and EmCab keeps **30%** (change it with `DRIVER_SHARE_PCT` in `backend/.env`). **Admin → Payouts** shows, per driver, the unpaid trips, the fares, EmCab's 30% and the 70% due, plus totals for the whole service.
- **Send ₹…** opens the trips being paid and the driver's UPI ID, with an **Open UPI app** button that fills in the amount on a phone.
- After sending the money from your own UPI app or bank, choose UPI, bank transfer or cash, enter the reference and tap **Mark as paid**. EmCab only records the payment; it doesn't move money itself. Each trip can only be paid once, and if a new trip finishes while the form is open, the app asks you to check the new amount.
- Drivers add a **UPI ID and/or bank account** (holder name, account number typed twice, IFSC, bank name) under **Where to send your pay** on their Trips page. The account number is stored encrypted (AES-256-GCM); everywhere it is shown as •••• and the last 4 digits, except in the admin's **Send** form, which shows the full number and IFSC with Copy buttons and records bank payouts as `A/c ••••1234 · IFSC`. The key comes from `DATA_KEY` in `backend/.env`, or from `JWT_SECRET` if that isn't set; changing it means drivers must enter their account again.
- Drivers see what they've earned, been paid and are still owed on their **Trips** page, and get a notice when a payout is recorded.

### Forgot password
**Forgot password?** on the login page (or **Forgot current password?** on the profile page) emails a link to the account's email address. The link opens `/reset-password`, works once, for 30 minutes, and at most 3 links are sent per account every 15 minutes. The reply is the same whether or not an account exists, so nobody can check which emails are registered. Resetting or changing a password signs out every other device.

To send real emails, set an SMTP account in `backend/.env` (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`; for Gmail use `smtp.gmail.com`, port 465 and an app password) and `APP_URL` to the address people open the app at. Without SMTP the link is printed in the backend terminal, and in demo mode it is also shown on screen as a **Test mode** box so you can try the flow. Never run demo mode or `SHOW_RESET_LINK=true` on a public server.

### Payments (citizens)
After a trip is completed, the invoice shows **Pay ₹…** (and History shows *Pay now* / *Paid*). The checkout page at `/pay/:id` offers:
- **UPI**: the citizen scans the EmCab QR (`frontend/public/upi-qr.jpg`; replace that file to change it), pays in any UPI app and enters the 12-digit UPI reference (UTR). An admin matches it with the UPI account in **Admin → Payments** and taps *Received* or *Not found*; the citizen's page updates live. Set `UPI_ID` in `backend/.env` to show the UPI ID and an "Open UPI app" button with the amount filled in.
- **Card** and **Netbanking**: **test mode only** (`PAYMENT_MODE=test`), so no money moves. Test card `4111 1111 1111 1111` succeeds and `4000 0000 0000 0002` is declined, with any future expiry and CVV. The browser checks the card and sends only the brand and last 4 digits; EmCab never receives or stores the card number or CVV.
- To take real card and netbanking payments, connect a payment gateway (for example Razorpay, Cashfree or PayU). That needs a merchant account and KYC, and its checkout replaces the test forms.

### Sign-up and blood donors
- Citizen and driver sign-up ask the same questions as the profile: optional photo, medical card, emergency contact, and **"alert me if someone nearby needs my blood group"** (needs a blood group).
- On a trip, or up to 24 hours after it, the patient's account, the assigned crew or an admin can tap **🩸 Patient needs blood? Ask nearby donors**. Donors whose group is compatible get a live alert and see the request at **/donate** (hospital and rough area only, never the exact address or patient name).
- A donor who taps **I can donate** shares their name, phone and blood group with the family and crew, who call them. The request can be closed once blood is arranged.
- Demo mode: two simulated donors answer each request within about 10 seconds.
- Donors are not yet filtered by distance, because EmCab doesn't store where donors live. The hospital still checks whether each donor can give blood.

### SOS and first-aid chat
- **SOS** (citizens, every page): 5-second countdown with Cancel, then books the nearest Full-Scale or Mid-Size ambulance, or a Mini Van if neither is nearby. If an ambulance is already booked, it opens that booking. If GPS fails it offers the last pinned location.
- **First-aid help**: chat that gives steps, an urgency level and a suggested vehicle. Answers come from Claude (`claude-opus-5-5`) when `ANTHROPIC_API_KEY` is set in `backend/.env` (or after `ant auth login`); restart the app after adding it. Without it, or if the AI fails, the built-in guide in `backend/src/services/firstAid.js` answers.
- Chat messages are not stored by EmCab. With the AI on they are sent to Anthropic. After 20 AI answers in 5 minutes per person, the guide takes over.
- The guide is general first aid. Have a medical professional review it before real use.

## 8. Demo mode
`DEMO_MODE=true` in `backend/.env` places simulated drivers around any pickup you set; they accept, drive, and complete trips automatically through the real API. There are `DEMO_DRIVERS_PER_SERVICE` (default 3) per service near each pickup. Real drivers are always offered a booking before simulated ones. Never enable in production.

**Driving in demo mode:** log in as a driver, set your location and go online. Simulated patients near you then book your vehicle type, about `DEMO_CASE_GAP_SEC` (default 20) seconds apart; they pause after three you do not accept, and **Send me a case now** asks for one straight away. Accept a case, tap **Simulate the drive**, tick the care checklist and complete the report.

**Cases** come from `backend/src/services/cases.js` and follow the vehicle: Bike and Mini Van minor, Mid-Size serious, Full-Scale critical, Pet Auto minor, Pet Ambulance serious. If a citizen writes patient notes, a fitting case is used, or their own words when none fits. Cases are invented and labelled as simulated on the invoice.

Test it with `DEMO_MODE=true DEMO_STEP_MS=300 DEMO_CASE_GAP_SEC=3 npm start` and `npm run test:demo`. Use a separate database from `test:e2e`, which expects no simulated drivers.

### Road routes
Vehicles follow real streets, and distances, ETAs and fares use road distance. Routes come from an OSRM server (OpenStreetMap roads), handled in `backend/src/services/routing.js`.
- The map shows the road ahead in red and the part already driven in grey. A real driver's marker comes from their GPS; if they take another road, a new route is fetched.
- The default is OSRM's free public demo server: about one request per second, no uptime promise. It receives trip coordinates, never names. For real use, run your own OSRM and set `ROUTING_URL` in `backend/.env`.
- If the router can't be reached, bookings still work: the app uses a straight line, drawn dashed and labelled as such.
- Which driver is offered a booking first is still decided by straight-line distance.
- Test: `npm run test:routing` (needs no database or internet).

## 9. Pricing
`fare = clamp((base + per_km × km + per_min × minutes) × night, min, max) + change fees`, whole rupees.
`km` = driver approach + pickup→hospital. The final invoice uses the driver's real GPS track (never less than the road-distance estimate) and real elapsed time. Bands: Bike ₹350 · Mini Van ₹1,500–2,500 · Mid-Size ₹3,000–5,000 · Full-Scale ₹5,000–15,000 (editable in Admin → Pricing).

**First-Aid Bike:** goes to the pickup, treats the patient on the spot and finishes there (₹350); it never transports. Afterwards the citizen can tap **Take me to hospital**, which sends a Mini Van Ambulance to the same place for a flat extra ₹2,000, as its own booking with its own invoice.
