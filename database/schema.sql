-- EmCab schema (MySQL 8+)
CREATE DATABASE IF NOT EXISTS emcab CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE emcab;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(160) NOT NULL UNIQUE,
  phone VARCHAR(20) NOT NULL UNIQUE,
  password_hash VARCHAR(100) NOT NULL,
  is_admin TINYINT(1) NOT NULL DEFAULT 0,
  active_role ENUM('citizen','driver') NOT NULL DEFAULT 'citizen',
  avatar MEDIUMBLOB NULL,                -- profile photo, resized in the browser (max 300 KB)
  avatar_type VARCHAR(20) NULL,
  avatar_key CHAR(24) NULL UNIQUE,       -- random, changes on every upload; used in the photo URL
  blood_group VARCHAR(5) NULL,           -- medical card: shown to the crew only during an active trip
  allergies VARCHAR(255) NULL,
  medical_conditions VARCHAR(255) NULL,
  emergency_contact_name VARCHAR(120) NULL,
  emergency_contact_phone VARCHAR(20) NULL,
  blood_donor TINYINT(1) NOT NULL DEFAULT 0, -- willing to be alerted to give blood in an emergency
  last_donated_at DATE NULL,             -- donors rest 90 days between donations and are not alerted meanwhile
  donations_count INT NOT NULL DEFAULT 0,
  password_changed_at INT UNSIGNED NULL, -- unix time; logins issued before this are signed out
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS service_categories (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(30) NOT NULL UNIQUE,
  name VARCHAR(80) NOT NULL,
  description VARCHAR(255) NOT NULL DEFAULT '',
  base_fare DECIMAL(10,2) NOT NULL,
  per_km DECIMAL(10,2) NOT NULL DEFAULT 0,
  per_min DECIMAL(10,2) NOT NULL DEFAULT 0,
  min_fare DECIMAL(10,2) NOT NULL,
  max_fare DECIMAL(10,2) NOT NULL,
  avg_speed_kmh INT NOT NULL DEFAULT 35,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 0,
  for_pets TINYINT(1) NOT NULL DEFAULT 0  -- 1 = carries dogs and cats to a vet, 0 = carries people
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS driver_tokens (
  id INT AUTO_INCREMENT PRIMARY KEY,
  token CHAR(32) NOT NULL UNIQUE,
  category_id INT NOT NULL,
  issued_by INT NOT NULL,
  note VARCHAR(160) NULL,
  expires_at DATETIME NULL,
  used_by INT NULL,
  used_at DATETIME NULL,
  revoked TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (category_id) REFERENCES service_categories(id),
  FOREIGN KEY (issued_by) REFERENCES users(id),
  FOREIGN KEY (used_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS drivers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL UNIQUE,
  category_id INT NOT NULL,
  vehicle_number VARCHAR(30) NOT NULL,
  license_number VARCHAR(40) NOT NULL,
  is_online TINYINT(1) NOT NULL DEFAULT 0,
  current_lat DECIMAL(10,7) NULL,
  current_lng DECIMAL(10,7) NULL,
  location_updated_at DATETIME NULL,
  payout_upi VARCHAR(100) NULL,         -- UPI ID the driver is paid on
  bank_holder VARCHAR(120) NULL,         -- bank account the driver is paid into
  bank_name VARCHAR(80) NULL,
  bank_ifsc CHAR(11) NULL,
  bank_account_enc VARCHAR(255) NULL,    -- account number, encrypted (AES-256-GCM)
  bank_last4 CHAR(4) NULL,
  bank_updated_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (category_id) REFERENCES service_categories(id),
  INDEX idx_drivers_online (is_online, category_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS pets (
  id INT AUTO_INCREMENT PRIMARY KEY,
  owner_id INT NOT NULL,
  type ENUM('dog','cat','other') NOT NULL,
  name VARCHAR(60) NOT NULL,
  breed VARCHAR(60) NULL,
  gender ENUM('male','female') NULL,
  birth_year SMALLINT NULL,              -- owners often know only the year
  weight_kg DECIMAL(5,1) NULL,
  vaccinated_on DATE NULL,               -- last yearly vaccination
  allergies VARCHAR(255) NULL,
  medical_conditions VARCHAR(255) NULL,
  handling_notes VARCHAR(255) NULL,      -- e.g. nervous with strangers, needs a muzzle
  photo MEDIUMBLOB NULL,                 -- resized in the browser (max 300 KB)
  photo_type VARCHAR(20) NULL,
  photo_key CHAR(24) NULL UNIQUE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (owner_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS bookings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  citizen_id INT NOT NULL,
  driver_id INT NULL,
  category_id INT NOT NULL,
  status ENUM('searching','accepted','arrived','picked_up','completed','cancelled','no_driver') NOT NULL DEFAULT 'searching',
  location_mode ENUM('gps','manual') NOT NULL,
  pickup_lat DECIMAL(10,7) NOT NULL,
  pickup_lng DECIMAL(10,7) NOT NULL,
  pickup_address VARCHAR(255) NULL,
  drop_lat DECIMAL(10,7) NULL,
  drop_lng DECIMAL(10,7) NULL,
  drop_address VARCHAR(255) NULL,
  patient_notes VARCHAR(500) NULL,
  pet_type ENUM('dog','cat','other') NULL, -- set only on pet services
  pet_name VARCHAR(60) NULL,
  pet_id INT NULL,                       -- the saved pet, if one was chosen (type and name are kept above)
  estimated_km DECIMAL(8,2) NULL,
  estimated_fare DECIMAL(10,2) NULL,
  change_fee DECIMAL(10,2) NOT NULL DEFAULT 0,
  flat_fare DECIMAL(10,2) NULL,          -- fixed price (hospital transfer after first aid)
  parent_booking_id INT NULL,            -- the First-Aid Bike booking this transfer follows
  is_sos TINYINT(1) NOT NULL DEFAULT 0,  -- booked with the one-tap SOS button
  final_fare DECIMAL(10,2) NULL,
  payout_id INT NULL,                    -- the driver payout that settled this trip (NULL = not paid yet)
  offered_driver_id INT NULL,
  offered_at DATETIME NULL,
  accepted_at DATETIME NULL,
  arrived_at DATETIME NULL,
  picked_up_at DATETIME NULL,
  completed_at DATETIME NULL,
  cancelled_at DATETIME NULL,
  cancelled_by ENUM('citizen','admin','system') NULL,
  cancel_reason VARCHAR(255) NULL,
  search_started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (citizen_id) REFERENCES users(id),
  FOREIGN KEY (driver_id) REFERENCES drivers(id),
  FOREIGN KEY (offered_driver_id) REFERENCES drivers(id),
  FOREIGN KEY (parent_booking_id) REFERENCES bookings(id),
  FOREIGN KEY (pet_id) REFERENCES pets(id) ON DELETE SET NULL,
  FOREIGN KEY (category_id) REFERENCES service_categories(id),
  INDEX idx_bookings_status (status),
  INDEX idx_bookings_payout (driver_id, payout_id),
  INDEX idx_bookings_citizen (citizen_id, created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS booking_rejections (
  id INT AUTO_INCREMENT PRIMARY KEY,
  booking_id INT NOT NULL,
  driver_id INT NOT NULL,
  reason ENUM('rejected','timeout','released') NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (booking_id) REFERENCES bookings(id),
  FOREIGN KEY (driver_id) REFERENCES drivers(id),
  INDEX idx_rej_booking (booking_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS service_changes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  booking_id INT NOT NULL,
  from_category_id INT NOT NULL,
  to_category_id INT NOT NULL,
  fee DECIMAL(10,2) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (booking_id) REFERENCES bookings(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS driver_locations (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  driver_id INT NOT NULL,
  booking_id INT NULL,
  lat DECIMAL(10,7) NOT NULL,
  lng DECIMAL(10,7) NOT NULL,
  accuracy_m DECIMAL(8,2) NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (driver_id) REFERENCES drivers(id),
  FOREIGN KEY (booking_id) REFERENCES bookings(id),
  INDEX idx_loc_booking (booking_id, recorded_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS treatment_reports (
  id INT AUTO_INCREMENT PRIMARY KEY,
  booking_id INT NOT NULL UNIQUE,
  driver_id INT NOT NULL,
  description TEXT NOT NULL,
  treatment_given TEXT NULL,
  hospital_name VARCHAR(160) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (booking_id) REFERENCES bookings(id),
  FOREIGN KEY (driver_id) REFERENCES drivers(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS invoices (
  id INT AUTO_INCREMENT PRIMARY KEY,
  booking_id INT NOT NULL UNIQUE,
  invoice_number VARCHAR(30) NOT NULL UNIQUE,
  distance_km DECIMAL(8,2) NOT NULL,
  duration_min DECIMAL(8,2) NOT NULL,
  base_fare DECIMAL(10,2) NOT NULL,
  distance_charge DECIMAL(10,2) NOT NULL,
  time_charge DECIMAL(10,2) NOT NULL,
  night_multiplier DECIMAL(4,2) NOT NULL DEFAULT 1,
  subtotal DECIMAL(10,2) NOT NULL,
  band_adjustment DECIMAL(10,2) NOT NULL DEFAULT 0,
  change_fee DECIMAL(10,2) NOT NULL DEFAULT 0,
  total DECIMAL(10,2) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (booking_id) REFERENCES bookings(id)
) ENGINE=InnoDB;

-- Demo mode only: what happened to the patient in a simulated case.
CREATE TABLE IF NOT EXISTS simulated_cases (
  booking_id INT PRIMARY KEY,
  title VARCHAR(160) NOT NULL,
  severity ENUM('minor','serious','critical') NOT NULL,
  patient_age INT NULL,
  patient_gender ENUM('Male','Female') NULL,
  situation VARCHAR(500) NOT NULL,
  vitals JSON NULL,
  equipment JSON NULL,
  care_steps JSON NOT NULL,
  outcome VARCHAR(500) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (booking_id) REFERENCES bookings(id)
) ENGINE=InnoDB;

-- Emergency blood requests for a trip, and the donors who answered.
CREATE TABLE IF NOT EXISTS blood_requests (
  id INT AUTO_INCREMENT PRIMARY KEY,
  booking_id INT NOT NULL,
  requested_by INT NOT NULL,
  blood_group VARCHAR(5) NOT NULL,
  hospital VARCHAR(160) NULL,
  units_needed TINYINT NOT NULL DEFAULT 1,  -- closes by itself once this many donors have given
  donors_alerted INT NOT NULL DEFAULT 0,
  alerted_at DATETIME NULL,
  status ENUM('open','closed') NOT NULL DEFAULT 'open',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  closed_at DATETIME NULL,
  FOREIGN KEY (booking_id) REFERENCES bookings(id),
  FOREIGN KEY (requested_by) REFERENCES users(id),
  INDEX (status, created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS blood_responses (
  id INT AUTO_INCREMENT PRIMARY KEY,
  request_id INT NOT NULL,
  donor_id INT NOT NULL,
  status ENUM('offered','donated','not_needed') NOT NULL DEFAULT 'offered', -- set by the family, crew or an admin
  marked_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY (request_id, donor_id),
  FOREIGN KEY (request_id) REFERENCES blood_requests(id),
  FOREIGN KEY (donor_id) REFERENCES users(id)
) ENGINE=InnoDB;

-- Payments for completed trips. Card and netbanking run in test mode (no money moves) until a
-- payment gateway is connected. UPI is paid with the EmCab QR and checked by an admin.
CREATE TABLE IF NOT EXISTS payments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  booking_id INT NOT NULL,
  citizen_id INT NOT NULL,
  amount DECIMAL(10,2) NOT NULL,
  method ENUM('card','upi','netbanking') NOT NULL,
  status ENUM('paid','failed','verifying','rejected') NOT NULL,
  reference VARCHAR(40) NULL,            -- test transaction id, or the UPI reference (UTR) the citizen typed
  card_brand VARCHAR(20) NULL,           -- only brand and last 4 digits are kept, never the card number
  card_last4 CHAR(4) NULL,
  bank VARCHAR(60) NULL,
  is_test TINYINT(1) NOT NULL DEFAULT 0,
  verified_by INT NULL,
  verified_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (booking_id) REFERENCES bookings(id),
  FOREIGN KEY (citizen_id) REFERENCES users(id),
  FOREIGN KEY (verified_by) REFERENCES users(id),
  INDEX (booking_id),
  INDEX (status)
) ENGINE=InnoDB;

-- "Forgot password" links: only a SHA-256 hash of the token is stored; each link works once, for 30 minutes.
CREATE TABLE IF NOT EXISTS password_resets (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX (user_id, created_at)
) ENGINE=InnoDB;

-- Money EmCab sends a driver: their share of completed trips not paid before. Sent outside the app
-- (UPI, bank transfer or cash) and recorded here with its reference.
CREATE TABLE IF NOT EXISTS driver_payouts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  driver_id INT NOT NULL,
  trips INT NOT NULL,
  gross DECIMAL(10,2) NOT NULL,          -- fares of those trips
  commission DECIMAL(10,2) NOT NULL,     -- EmCab's part
  amount DECIMAL(10,2) NOT NULL,         -- sent to the driver
  share_pct DECIMAL(5,2) NOT NULL,       -- driver share used, e.g. 70
  method ENUM('upi','bank','cash') NOT NULL,
  reference VARCHAR(60) NULL,            -- UPI reference (UTR) or bank transaction id
  note VARCHAR(255) NULL,
  paid_to VARCHAR(100) NULL,             -- UPI ID it was sent to
  paid_by INT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (driver_id) REFERENCES drivers(id),
  FOREIGN KEY (paid_by) REFERENCES users(id),
  INDEX (driver_id, created_at)
) ENGINE=InnoDB;

-- Bengaluru hospitals, loaded from database/hospitals.json by `npm run db:init` (replaced on every run).
-- priority: 0 = emergency care listed, 1 = general / multi-speciality / unknown, 2 = one main speciality,
--           3 = not for ambulance trips (no emergency, or eye / dental / Ayurveda / ... only).
-- kind 'vet' = vet clinics for the pet services, from database/vets.json (OpenStreetMap); priority 0 = open 24 hours.
CREATE TABLE IF NOT EXISTS hospitals (
  id INT AUTO_INCREMENT PRIMARY KEY,
  kind ENUM('human','vet') NOT NULL DEFAULT 'human',
  name VARCHAR(120) NOT NULL,
  type VARCHAR(30) NULL,
  speciality VARCHAR(255) NULL,
  emergency TINYINT(1) NULL,
  beds INT NULL,
  phone VARCHAR(60) NULL,
  website VARCHAR(160) NULL,
  address VARCHAR(255) NULL,
  area VARCHAR(80) NULL,
  pincode VARCHAR(10) NULL,
  lat DECIMAL(10,7) NOT NULL,
  lng DECIMAL(10,7) NOT NULL,
  priority TINYINT NOT NULL DEFAULT 1,
  INDEX (lat, lng),
  INDEX (name)
) ENGINE=InnoDB;

-- Medicine delivery. Only an admin can add a pharmacy, after checking its drug licence.
CREATE TABLE IF NOT EXISTS pharmacies (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL UNIQUE,           -- the account that runs the counter
  name VARCHAR(120) NOT NULL,
  licence_number VARCHAR(60) NOT NULL,   -- retail drug licence
  pharmacist_name VARCHAR(120) NOT NULL,
  phone VARCHAR(20) NOT NULL,
  address VARCHAR(255) NOT NULL,
  lat DECIMAL(10,7) NOT NULL,
  lng DECIMAL(10,7) NOT NULL,
  is_open TINYINT(1) NOT NULL DEFAULT 0,   -- switched by the pharmacy
  is_active TINYINT(1) NOT NULL DEFAULT 1, -- switched by an admin
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;

-- requested (pharmacy checks the prescription) > quoted (patient sees the price) > confirmed (being packed,
-- the delivery clock runs) > on_the_way > delivered
CREATE TABLE IF NOT EXISTS medicine_orders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  citizen_id INT NOT NULL,
  pharmacy_id INT NULL,                  -- the one pharmacy that can see the order now
  status ENUM('requested','quoted','confirmed','on_the_way','delivered','rejected','cancelled','no_pharmacy') NOT NULL DEFAULT 'requested',
  prescription MEDIUMBLOB NOT NULL,      -- photo, resized in the browser (max 1.5 MB); served only after login
  prescription_type VARCHAR(20) NOT NULL,
  patient_name VARCHAR(120) NOT NULL,
  allergies VARCHAR(255) NULL,
  notes VARCHAR(500) NULL,
  address VARCHAR(255) NOT NULL,
  lat DECIMAL(10,7) NOT NULL,
  lng DECIMAL(10,7) NOT NULL,
  distance_km DECIMAL(6,2) NULL,         -- straight line from the pharmacy
  items JSON NULL,                       -- [{ name, qty, price }], entered by the pharmacy; price is for the whole line
  medicines_total DECIMAL(10,2) NULL,
  delivery_fee DECIMAL(10,2) NOT NULL,
  total DECIMAL(10,2) NULL,              -- paid to the pharmacy's rider, by cash or UPI
  rider_name VARCHAR(120) NULL,
  rider_phone VARCHAR(20) NULL,
  delivery_code CHAR(4) NOT NULL,        -- the patient gives it to the rider
  code_tries TINYINT NOT NULL DEFAULT 0,
  reason VARCHAR(255) NULL,              -- why it was rejected or cancelled
  cancelled_by ENUM('citizen','pharmacy','system') NULL,
  assigned_at DATETIME NULL,
  quoted_at DATETIME NULL,
  confirmed_at DATETIME NULL,
  due_at DATETIME NULL,
  dispatched_at DATETIME NULL,
  delivered_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (citizen_id) REFERENCES users(id),
  FOREIGN KEY (pharmacy_id) REFERENCES pharmacies(id),
  INDEX (status),
  INDEX (citizen_id, created_at),
  INDEX (pharmacy_id, status)
) ENGINE=InnoDB;

-- Pharmacies that could not take an order, so it is not sent to them again.
CREATE TABLE IF NOT EXISTS medicine_passes (
  order_id INT NOT NULL,
  pharmacy_id INT NOT NULL,
  reason ENUM('passed','timeout') NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (order_id, pharmacy_id),
  FOREIGN KEY (order_id) REFERENCES medicine_orders(id),
  FOREIGN KEY (pharmacy_id) REFERENCES pharmacies(id)
) ENGINE=InnoDB;
