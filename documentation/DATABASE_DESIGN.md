# EmCab – Database Design (MySQL 8)

Scripts: `database/schema.sql` (tables) and `database/seed.sql` (service categories only — no fake users/drivers).

## ER overview
```
users 1───0..1 drivers ───* driver_locations
  │               │
  │ citizen_id    │ driver_id
  ▼               ▼
bookings ───* booking_rejections
  │  ├──* service_changes
  │  ├──0..1 treatment_reports
  │  └──0..1 invoices
  ▼
service_categories 1───* driver_tokens ──0..1 users (used_by)
```

## Tables

### users
| Column | Type | Notes |
|---|---|---|
| id | INT PK AI | |
| full_name | VARCHAR(120) | |
| email | VARCHAR(160) UNIQUE | |
| phone | VARCHAR(20) UNIQUE | |
| password_hash | VARCHAR(100) | bcrypt |
| is_admin | TINYINT(1) | created via CLI only |
| active_role | ENUM('citizen','driver') | current mode |
| avatar / avatar_type / avatar_key | MEDIUMBLOB / VARCHAR / CHAR(24) UNIQUE | profile photo; the random key is used in its URL |
| blood_group, allergies, medical_conditions | VARCHAR NULL | medical card, shown to the crew only during an active trip |
| emergency_contact_name / emergency_contact_phone | VARCHAR NULL | |
| blood_donor | TINYINT(1) | opted in to emergency blood alerts |
| created_at / updated_at | DATETIME | |

### hospitals
| Column | Notes |
|---|---|
| name, type, speciality, emergency (1/0/NULL), beds, phone, website, address, area, pincode, lat, lng | from `database/hospitals.json` (the Bengaluru hospitals spreadsheet); replaced on every `npm run db:init` |
| kind | `human` = hospital, `vet` = vet clinic from `database/vets.json` (OpenStreetMap); never mixed |
| priority | 0 = emergency care listed (vets: open 24 hours), 1 = general / multi-speciality / unknown, 2 = one main speciality, 3 = not suggested for ambulances (no emergency, or eye / dental / Ayurveda / … only) |

Bookings keep their own copy of the hospital name and position (`drop_address`, `drop_lat`, `drop_lng`), so reloading the list never changes past trips.

### driver_payouts
| Column | Notes |
|---|---|
| driver_id FK drivers, paid_by FK users | |
| trips, gross, commission, amount, share_pct | `amount` = the driver's share of `gross`; `commission` = EmCab's part |
| method ENUM('upi','bank','cash'), reference, note, paid_to | money is sent outside the app; this records it |

`bookings.payout_id` marks a completed trip as paid to its driver. Where the driver wants to be paid: `drivers.payout_upi`, and the bank account `bank_holder, bank_name, bank_ifsc, bank_last4, bank_updated_at` with the account number in `bank_account_enc`, encrypted with AES-256-GCM (`v1:iv:tag:data`).

### password_resets
| Column | Notes |
|---|---|
| user_id FK users | |
| token_hash CHAR(64) UNIQUE | SHA-256 of the emailed token; the token itself is never stored |
| expires_at, used_at, created_at | a link works once, for 30 minutes; a reset marks every open link used |

`users.password_changed_at` (unix time) is set on every reset or password change; logins issued before it stop working.

### payments
| Column | Notes |
|---|---|
| booking_id FK bookings, citizen_id FK users, amount | amount is the invoice total |
| method ENUM('card','upi','netbanking'), status ENUM('paid','failed','verifying','rejected') | one `paid` or `verifying` payment per trip |
| reference | test transaction id, or the citizen's UPI reference (UTR) |
| card_brand, card_last4, bank | never the full card number or CVV |
| is_test, verified_by FK users, verified_at, created_at | |

### blood_requests
| Column | Notes |
|---|---|
| booking_id FK bookings, requested_by FK users | the trip and who asked |
| blood_group, hospital | what is needed and where |
| status ENUM('open','closed'), created_at, closed_at | |

### blood_responses
| Column | Notes |
|---|---|
| request_id FK blood_requests, donor_id FK users | UNIQUE together: a donor answers once |

### service_categories
| Column | Type | Notes |
|---|---|---|
| id | INT PK | |
| code | VARCHAR(30) UNIQUE | FIRST_AID_BIKE, MINI_VAN, MID_SIZE, FULL_SCALE, PET_AUTO, PET_AMBULANCE |
| name, description | | |
| base_fare, per_km, per_min, min_fare, max_fare | DECIMAL(10,2) | pricing band |
| avg_speed_kmh | INT | for ETA |
| is_active | TINYINT(1) | |
| sort_order | INT | |
| for_pets | TINYINT(1) | 1 = carries pets to a vet clinic |

### pets
| id PK, owner_id FK users, type ENUM('dog','cat','other'), name, breed, gender ENUM('male','female'), birth_year, weight_kg, vaccinated_on, allergies, medical_conditions, handling_notes, photo, photo_type, photo_key UNIQUE, created_at |

### driver_tokens
| id PK, token CHAR(32) UNIQUE, category_id FK, issued_by FK users, note, expires_at NULL, used_by FK users NULL, used_at NULL, revoked TINYINT, created_at |

### drivers
| id PK, user_id FK UNIQUE, category_id FK, vehicle_number, license_number, is_online, current_lat DECIMAL(10,7), current_lng, location_updated_at, created_at |

### bookings
| Column | Notes |
|---|---|
| id, citizen_id FK users, driver_id FK drivers NULL, category_id FK | |
| status ENUM | searching, accepted, arrived, picked_up, completed, cancelled, no_driver |
| location_mode ENUM('gps','manual') | |
| pickup_lat/lng/address, drop_lat/lng/address | drop optional |
| patient_notes | |
| pet_type ENUM('dog','cat','other') NULL, pet_name NULL | set only on pet services |
| pet_id FK pets NULL | the saved pet, if one was chosen; becomes NULL when the profile is deleted |
| estimated_km, estimated_fare, change_fee, final_fare | |
| flat_fare NULL | fixed price, set on hospital transfers |
| is_sos | booked with the SOS button |
| parent_booking_id FK bookings NULL | the First-Aid Bike booking a transfer follows |
| offered_driver_id, offered_at | current pending offer |
| accepted_at, arrived_at, picked_up_at, completed_at, cancelled_at, cancelled_by, cancel_reason | |
| created_at, updated_at | |
Indexes: `(status)`, `(citizen_id, created_at)`, `(driver_id)`, `(offered_driver_id)`.

### booking_rejections
| id, booking_id FK, driver_id FK, reason ENUM('rejected','timeout'), created_at |

### simulated_cases (demo mode only)
booking_id PK/FK, title, severity ENUM(minor, serious, critical), patient_age, patient_gender, situation, vitals JSON, equipment JSON, care_steps JSON, outcome, created_at

### service_changes
| id, booking_id FK, from_category_id, to_category_id, fee, created_at |

### driver_locations
| id BIGINT PK, driver_id FK, booking_id FK NULL, lat, lng, accuracy_m, recorded_at | index `(booking_id, recorded_at)` |

### treatment_reports
| id, booking_id UNIQUE FK, driver_id FK, description TEXT, treatment_given TEXT, hospital_name, created_at |

### invoices
| id, booking_id UNIQUE FK, invoice_number UNIQUE, distance_km, duration_min, base_fare, distance_charge, time_charge, night_multiplier, subtotal, band_adjustment, change_fee, total, created_at |

## Integrity rules
- One driver profile per user (`UNIQUE(user_id)`).
- One report and one invoice per booking.
- Matching guarantees a driver has at most one pending offer / active trip (checked in queries; accept uses conditional UPDATE).
