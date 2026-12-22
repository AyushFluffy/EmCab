# EmCab – Product Requirements Document

## 1. Goals
1. Let citizens book the right tier of emergency transport in seconds.
2. Match bookings to the nearest available, verified driver automatically.
3. Give citizens real-time visibility (driver identity, live position, ETA).
4. Produce transparent pricing, an invoice, and a treatment summary for every trip.
5. Give the operator (admin) control over drivers, pricing and oversight.

Non-goals (v1): online payments, hospital integrations, native mobile apps, multi-language UI.

## 2. Personas
- **Citizen (Priya)** – needs help fast for a family member; may be panicking; on a phone.
- **Driver/Crew (Ravi)** – employed by the operator; uses a phone mounted in the vehicle.
- **Admin (Operations desk)** – issues tokens to new crew, adjusts pricing, watches live activity.

## 3. Functional requirements

### 3.1 Accounts & roles
| ID | Requirement |
|---|---|
| A1 | Citizen registers with name, email, phone, password; logs in with email or phone + password. |
| A2 | Passwords stored as bcrypt hashes; sessions use signed JWTs. |
| A3 | Driver registration requires a valid, unused, unexpired, unrevoked **company token**. The token fixes the driver's service category. |
| A4 | An existing citizen can redeem a token to add a driver profile to the same account. |
| A5 | A user with a driver profile can switch active role between *citizen* and *driver*. Switching to citizen takes the driver offline. A driver cannot switch while on an active trip. |
| A7 | Every user has a profile page with a photo, past rides or trips with totals, editable details and password change. Citizens can add a medical card and an emergency contact, shared with the crew only during an active trip. |
| A8 | Sign-up asks the profile questions (photo, medical card, emergency contact) and whether the person is willing to donate blood in an emergency. |
| A9 | For a trip, the family, crew or an admin can ask for blood; only opted-in donors with a compatible group are alerted, and a donor's contact is shared only when they choose to help. |
| A12 | Drivers keep 70% of each completed fare (configurable). The admin sees what every driver is owed, sends it by UPI or bank, and records it; drivers see earned, paid and due. |
| A11 | A user who forgot their password gets an emailed one-time link (30 minutes) to set a new one. Resetting or changing a password signs out other devices. |
| A10 | After a completed trip the citizen pays by UPI (EmCab QR, checked by an admin), card or netbanking (test mode until a payment gateway is connected). A trip can't be paid twice, and card numbers are never stored. |
| A6 | Admin accounts are created by a CLI script (no public sign-up). Admins log in through the same login and land on the admin dashboard. |

### 3.2 Location
| ID | Requirement |
|---|---|
| L1 | **Auto** mode uses browser GPS (`navigator.geolocation`). |
| L2 | **Manual** mode lets the user drop/drag a pin on the map. |
| L3 | Optional destination (hospital) pin. Optional address/landmark text. |
| L4 | Map provider: Google Maps when `VITE_GOOGLE_MAPS_API_KEY` is set; OpenStreetMap (Leaflet) fallback otherwise. |

### 3.3 Services & pricing
| ID | Requirement |
|---|---|
| P1 | Four categories for people (First-Aid Bike, Mini Van, Mid-Size, Full-Scale) and two for pets (Pet Auto, Pet Ambulance) — stored in DB, editable by admin. |
| P2 | Fare = base + per-km × distance + per-min × duration, × night multiplier (22:00–06:00), clamped to the category's min/max band. |
| P3 | Distance = driver approach (driver→pickup, when a driver is known) + trip (pickup→destination). This is the "location" component. |
| P4 | Estimate shown before booking; final fare computed at completion from the actually tracked GPS distance and real elapsed time (never less than the road-distance estimate), still clamped to the band. |
| P5 | Changing service after booking costs a flat **₹1,000**, added to the final invoice. |
| P6 | First-Aid Bike treats on the spot and never transports. After it completes, the citizen can choose **Take me to hospital**: a Mini Van Ambulance for a flat extra **₹2,000**, regardless of distance, offered for 2 hours. |
| P7 | Pet Auto and Pet Ambulance take a dog, cat or other pet and its owner to a Bengaluru vet clinic. They are kept apart from the services for people: separate drivers and destinations, no SOS, no switching between the two, and a pet trip never blocks booking an ambulance. |
| P8 | Citizens can save pet profiles and pick one when booking. The profile is private to the owner, and shown to the driver only for that trip. |

### 3.4 SOS and first-aid chat
| ID | Requirement |
|---|---|
| S1 | SOS on every citizen page: 5-second countdown, then the nearest equipped ambulance is booked from GPS alone. |
| S2 | First-aid chat gives steps, urgency and a suggested vehicle. It must still answer when the AI is unavailable. |

### 3.5 Booking lifecycle
`searching → accepted → arrived → picked_up → completed`, plus `cancelled` and `no_driver`. First-Aid Bike skips `picked_up`: `searching → accepted → arrived → completed`.

| ID | Requirement |
|---|---|
| B1 | Citizen can have only one active booking at a time. |
| B2 | On creation the system offers the booking to the nearest online, free driver of the category whose GPS was updated in the last 5 minutes. |
| B3 | A driver has 30 s to accept or reject; timeout counts as rejection and the next driver is offered. |
| B4 | If no driver is found within 5 minutes, status becomes `no_driver` and the citizen is told. |
| B5 | After acceptance citizen sees: driver name, phone number, vehicle number, live location, ETA, map. |
| B6 | Citizen may **change service** (before pickup; +₹1,000) — the current driver is released and matching restarts. |
| B7 | Citizen may **cancel** before pickup. |
| B8 | Driver marks *arrived*, *patient on board*, and *completed* (with treatment report). |

### 3.6 After treatment
| ID | Requirement |
|---|---|
| T1 | On completion the driver files a report: treatment description, care given, hospital handed over to. |
| T2 | System generates an invoice (number, line items, total). |
| T3 | Citizen sees invoice + description + a "Get well soon / good luck" message. |

### 3.7 Real-time
| ID | Requirement |
|---|---|
| R1 | Driver app streams real GPS positions (watchPosition) while online. No simulated movement. |
| R2 | Citizen receives position updates and status changes instantly via WebSocket (Socket.IO). |
| R3 | Drivers receive offers instantly via WebSocket. |

### 3.8 History
Citizens see their past bookings; drivers see their trips; admins see all bookings.

### 3.9 Admin
Dashboard stats, booking list with filters, driver list (online/busy), token issue/revoke, category price editing, user list.

## 4. Non-functional
- Responsive (mobile-first) UI, Uber/Rapido-inspired.
- All data persisted in MySQL 8.
- Secrets in environment variables; `.env.example` provided.
- Role-based authorization on every endpoint.
- Simple architecture: one Node.js API + one React SPA.
