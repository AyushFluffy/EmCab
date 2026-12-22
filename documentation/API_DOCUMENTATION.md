# EmCab – API Documentation

Base URL: `http://localhost:4000/api`. JSON in/out. Authenticated endpoints need `Authorization: Bearer <jwt>`.
Errors: `{ "error": "message" }` with 4xx/5xx status.

## Auth
| Method | Path | Auth | Body | Result |
|---|---|---|---|---|
| POST | `/auth/register` | – | `full_name, email, phone, password` | `{token, user}` (citizen) |
| POST | `/auth/register-driver` | – | `full_name, email, phone, password, category_id, vehicle_number, license_number` | `{token, user}` (driver, active_role=driver) |
| POST | `/auth/login` | – | `identifier` (email or phone), `password` | `{token, user}` |
| POST | `/auth/forgot-password` | – | `identifier` (email or phone) | `{message}`, the same whether or not the account exists; emails a reset link (max 3 per 15 min). Only when email isn't set up and in demo mode: also `dev_reset_url` |
| POST | `/auth/reset-password` | – | `token` (from the link), `password` (min 8) | `{message}`. 400 if the link is wrong, used or older than 30 min. Signs out every device |
| GET | `/auth/me` | any | – | `{user}` incl. `driver` profile, `is_admin` |
| POST | `/auth/become-driver` | any | `category_id, vehicle_number, license_number` | adds driver profile to current account |
| POST | `/auth/switch-role` | any | `role: 'citizen'|'driver'` | `{user}` |

## Categories
| GET | `/categories` | – | active categories with pricing; `for_pets` = 1 on Pet Auto and Pet Ambulance |
| GET | `/hospitals?lat=&lng=&q=&kind=` | logged in | nearest 8 hospitals suitable for an ambulance, or with `q` up to 15 matching name, area, address or pincode (any hospital). Each has `distance_km`, `emergency`, `speciality`, `for_ambulance`. `kind=vet` returns vet clinics instead |

## Pet profiles (owner only)
| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/pets` | – | `{pets}`: your saved pets |
| POST | `/pets` | `type, name, breed?, gender?, birth_year?, weight_kg?, vaccinated_on?, allergies?, medical_conditions?, handling_notes?` | 201 `{pet}`; at most 10 |
| PUT | `/pets/:id` | same as POST | replaces the details |
| DELETE | `/pets/:id` | – | past bookings keep the pet's name and type |
| PUT / DELETE | `/pets/:id/photo` | `image` (data URL, max 300 KB) | set or remove the photo |

Another person's pet always returns 404. During an active trip, `GET /bookings/:id` includes the saved pet as `pet`.

## Bookings (citizen)
| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/bookings/estimate` | `category_id, pickup_lat, pickup_lng, drop_lat?, drop_lng?` | `{estimated_fare, km, trip_km, approach_km, eta_min, drivers_available, approximate}` by road; without `category_id`: `{estimates, route, nearby_drivers}` for the services for people, or with `for_pets: true` the pet ones |
| POST | `/bookings` | `category_id, location_mode, pickup_lat, pickup_lng, pickup_address?, drop_lat?, drop_lng?, drop_address?, patient_notes?, pet_type?, pet_name?, pet_id?` | 201 `{booking}`; 409 if active booking exists (pet trips are counted separately). Pet services need `pet_id` (one of your saved pets) or `pet_type`: `dog`, `cat` or `other` |
| GET | `/bookings` | – | own history (citizen) |
| GET | `/bookings/active` | – | current active booking or `null` |
| GET | `/bookings/:id` | – | full detail: driver (name, phone, vehicle, lat/lng, eta), report, invoice. Citizen owner, assigned driver or admin. |
| POST | `/bookings/:id/change-service` | `category_id` | +₹1000, re-match. 409 for hospital transfers, once a First-Aid Bike has arrived, or for pet trips; 400 when changing to a pet service |
| GET | `/payments/options` | – | `{test_mode, banks, upi: {upi_id, payee, qr}}` |
| POST | `/payments/card` | `booking_id, brand, last4` | test mode only. Never send the card number. 402 if declined (last 4 = 0002) |
| POST | `/payments/netbanking` | `booking_id, bank, approved` | test mode only. 402 if cancelled at the bank |
| POST | `/payments/upi` | `booking_id, utr` (12 digits) | records a UPI payment as `verifying` until an admin checks it |
| GET | `/admin/payouts` | – | `{share_pct, totals: {gross, paid, due, commission}, drivers: [...due_trips, due_gross, due, due_commission, paid, payout_upi], payouts: [...]}` |
| GET | `/admin/payouts/drivers/:id` | – | the unpaid trips a payout would cover, with each trip's split and the total `amount`; `driver.bank` includes the full `account_number` (the only place it is returned) |
| POST | `/admin/payouts` | `driver_id, method` (upi/bank/cash), `reference` (not needed for cash), `note?`, `expected_amount?` | records a payout of every unpaid trip; 409 if nothing is due or the amount changed. The driver gets socket `payout:sent` |
| GET | `/drivers/me/earnings` | – | driver: `{share_pct, trips, gross, earned, paid, due, due_trips, payout_upi, payouts}` |
| PATCH | `/drivers/me/payout` | `payout_upi` | driver: set or clear the UPI ID payouts go to |
| PUT | `/drivers/me/bank` | `account_holder, account_number` (9–18 digits), `confirm_account_number?`, `ifsc`, `bank_name?` | driver: save the bank account for salary. Returns `{bank: {holder, bank_name, ifsc, last4, updated_at}}`, never the full number |
| DELETE | `/drivers/me/bank` | – | driver: remove the bank account |
| GET | `/admin/payments` | – | all payment attempts, UPI ones waiting for checks first |
| POST | `/admin/payments/:id/verify` | `approve` | mark a UPI payment `paid` or `rejected`; the citizen gets socket `payment:updated` |
| POST | `/blood/requests` | `booking_id, blood_group?, hospital?` | ask compatible donors for blood (patient, assigned crew or admin; during a trip or up to 24 h after). Returns `{request, donors_alerted}`; donors get socket `blood:request` |
| GET | `/blood/requests` | – | for a donor: open requests their group can give to. Returns `{donor, blood_group, requests}` |
| POST | `/blood/requests/:id/respond` | – | donor offers to help; shares name and phone with the family and crew (socket `blood:response`) |
| POST | `/blood/requests/:id/close` | – | close a request once blood is arranged |
| GET | `/profile` | – | your user plus `rides` totals (and `trips` totals if you have a driver profile) |
| PATCH | `/profile` | `full_name, phone, blood_group?, allergies?, medical_conditions?, emergency_contact_name?, emergency_contact_phone?` | edit details and medical card |
| PUT | `/profile/avatar` | `image` (data URL: JPEG, PNG or WebP, max 300 KB) | set profile photo; returns `user.avatar_url` |
| DELETE | `/profile/avatar` | – | remove profile photo |
| POST | `/profile/password` | `current_password, new_password` | change password; returns a new `token` for this device, other devices are signed out |
| GET | `/avatars/:key` | – | the photo itself, no login needed (the key is random and changes on each upload) |
| POST | `/bookings/sos` | `pickup_lat, pickup_lng, location_mode?, patient_notes?` | one-tap SOS: nearest equipped ambulance. Returns `{booking, existing}`; `existing: true` if one was already active |
| POST | `/assistant` | `messages: [{role: user or assistant, text}]` | first-aid chat (any logged-in user). Returns `{reply, steps, level, service, source}`; `source` is `ai` or `guide` |
| POST | `/bookings/:id/hospital-transfer` | `drop_lat?, drop_lng?, drop_address?` | after a completed First-Aid Bike booking: creates a linked Mini Van booking at a flat ₹2000 |
| POST | `/bookings/:id/cancel` | `reason?` | before pickup |

## Bookings (driver)
| POST | `/bookings/:id/accept` | – | only the offered driver |
| POST | `/bookings/:id/reject` | – | moves to next driver |
| POST | `/bookings/:id/arrived` | – | accepted → arrived |
| POST | `/bookings/:id/picked-up` | – | arrived → picked_up (409 for First-Aid Bike) |
| POST | `/bookings/:id/complete` | `description, treatment_given?, hospital_name?` | creates report + invoice; from picked_up, or from arrived for First-Aid Bike |

## Drivers
| PATCH | `/drivers/me/status` | `is_online: bool` | needs a fresh location to go online |
| POST | `/drivers/me/location` | `lat, lng, accuracy?` | updates position, streams to citizen |
| GET | `/drivers/me/current` | – | `{offer, active}` |
| GET | `/drivers/me/trips` | – | trip history |

## Admin (requires `is_admin`)
| GET | `/admin/stats` | counts, revenue, online drivers |
| GET | `/admin/bookings?status=` | all bookings |
| GET | `/admin/users` | all users |
| GET | `/admin/drivers` | drivers with online/busy state |
| PUT | `/admin/categories/:id` | `base_fare, per_km, per_min, min_fare, max_fare, avg_speed_kmh, is_active` |

## WebSocket (Socket.IO, same origin as API)
Connect with `auth: { token: <jwt> }`. The server places each socket in room `user:<id>`.

| Event (server → client) | Payload | Recipient |
|---|---|---|
| `booking:offer` | booking summary + `expires_in_sec` | offered driver |
| `booking:offer_revoked` | `{booking_id}` | driver whose offer expired / was cancelled |
| `booking:updated` | `{booking_id, status}` | citizen and driver |
| `driver:location` | `{booking_id, lat, lng, eta_min, distance_km, along_km, route_id, at}` | citizen of active booking |

## Demo (only when DEMO_MODE=true)
| GET | `/config` | – | `{demo_mode}` |
| POST | `/demo/spawn` | any | `lat, lng` → places simulated drivers nearby |

## Health
`GET /api/health` → `{ ok: true, db: true }`

## Demo mode only (`DEMO_MODE=true`)
| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/demo/spawn` | `lat, lng` | places simulated drivers near a point |
| POST | `/demo/case` | – | driver, online: a simulated patient nearby books this driver's vehicle type. 409 if offline or already on a case |

Booking details include `case` (title, severity, situation, vitals, equipment, care_steps, outcome) for simulated cases, otherwise `null`.

Sign-up (`/auth/register`, `/auth/register-driver`) also accepts the optional profile fields: `blood_group, allergies, medical_conditions, emergency_contact_name, emergency_contact_phone, blood_donor`. `blood_donor: true` needs a `blood_group`.
