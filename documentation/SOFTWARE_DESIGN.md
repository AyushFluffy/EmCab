# EmCab – Software Design

## 1. Architecture
```
 ┌──────────────────────┐   HTTPS (REST, JWT)    ┌───────────────────────────┐     ┌──────────┐
 │  React SPA (Vite)    │ ─────────────────────▶ │ Node.js + Express API     │ ──▶ │ MySQL 8  │
 │  citizen / driver /  │ ◀───────────────────── │  • auth, bookings, admin  │     └──────────┘
 │  admin views         │   WebSocket (Socket.IO)│  • matching engine        │
 │  Google Maps/Leaflet │ ◀════════════════════▶ │  • offer-timeout sweeper  │
 └──────────────────────┘                        └───────────────────────────┘
```
- **Frontend**: React 18 + React Router + Vite. Plain CSS. Socket.IO client.
- **Backend**: Express 4, mysql2/promise pool, bcryptjs, jsonwebtoken, socket.io.
- **DB**: MySQL 8 (InnoDB, utf8mb4).

## 2. Backend modules (`backend/src`)
| File | Responsibility |
|---|---|
| `server.js` | HTTP server, Express app, Socket.IO, sweeper start |
| `config/db.js` | MySQL pool + `query`/`transaction` helpers |
| `middleware/auth.js` | JWT verification, `requireAdmin`, `requireDriver`, `requireCitizen` |
| `routes/auth.js` | register, login, me, switch-role, driver registration |
| `routes/categories.js` | public category list |
| `routes/bookings.js` | estimate, create, list, detail, change service, cancel, driver state transitions |
| `routes/drivers.js` | online toggle, location updates, current job, trips |
| `routes/admin.js` | stats, users, drivers, bookings, tokens, pricing |
| `services/pricing.js` | Haversine distance, fare formula, ETA |
| `services/matching.js` | find nearest driver, offer, timeout, re-match |
| `services/realtime.js` | Socket.IO auth, rooms, emit helpers |
| `scripts/create-admin.js` | create/promote admin from CLI |

## 3. Key flows

### 3.1 Booking & matching
1. Citizen `POST /api/bookings` → row inserted with `status='searching'`.
2. `matching.offerNext(bookingId)`:
   - SELECT online drivers of the category, location fresh (<5 min), with no active booking and no pending offer, not previously rejected for this booking; order by Haversine distance; limit 1 (within `MATCH_RADIUS_KM`).
   - If found → `offered_driver_id`, `offered_at` set; emit `booking:offer` to `user:<driverUserId>`.
   - If none → booking stays `searching`; sweeper retries; after `SEARCH_TIMEOUT_SEC` → `no_driver`.
3. Driver `POST /accept` uses a conditional UPDATE (`WHERE status='searching' AND offered_driver_id=?`) so two actors can never both win.
4. Driver `POST /reject` → row in `booking_rejections`, immediately `offerNext`.
5. Sweeper (every 5 s): expired offers (> `OFFER_TIMEOUT_SEC`) → recorded as `timeout` rejection → `offerNext`; unoffered searching bookings → retry.

### 3.2 Live tracking
- Driver browser: `navigator.geolocation.watchPosition` → `POST /api/drivers/me/location` (throttled ~3 s).
- Server updates `drivers.current_lat/lng`; if the driver has an active booking it inserts into `driver_locations` and emits `driver:location {lat,lng,eta_min,distance_km,along_km,route_id}` (distance and ETA along the road route, see `services/routing.js`) to the citizen's room.
- Nothing is simulated: if no GPS fixes arrive, the citizen's map simply shows the last known position and its timestamp.

### 3.3 Change service
Allowed in `searching | accepted | arrived`. Sets new `category_id`, `change_fee += 1000`, clears driver, logs `service_changes`, re-estimates, status back to `searching`, notifies released driver, re-matches.

### 3.4 Completion
`POST /complete` (driver, status `picked_up`; First-Aid Bike: `arrived`) in one transaction: sum tracked distance from `driver_locations` (since pickup) → final fare (pricing service) → insert `treatment_reports` + `invoices` → status `completed`. Emits `booking:updated`.

### 3.5 Role switching
`users.active_role` stores the current mode. Switching to `driver` requires a `drivers` row; switching to `citizen` sets `is_online=0`. Blocked during an active booking.

## 4. Pricing formula
```
km      = approach_km + trip_km            (trip_km = 0 if no destination)
minutes = km / avg_speed_kmh * 60
raw     = base_fare + per_km * km + per_min * minutes
raw     = raw * NIGHT_MULTIPLIER  if 22:00–06:00 (server local time)
fare    = clamp(raw, min_fare, max_fare) + change_fee
```

## 5. Security
- bcrypt (10 rounds); JWT (HS256, `JWT_SECRET`, 7-day expiry); token payload carries only user id.
- Every request re-reads the user row (role/admin changes take effect immediately).
- Ownership checks on every booking read/write.
- Driver tokens: 128-bit random, one-time, optional expiry, revocable.
- Parameterized SQL everywhere.

## 6. Configuration
All via `backend/.env` and `frontend/.env` (see `.env.example` files).
