const config = require('../config/env');
const { query, one } = require('../config/db');
const { haversineKm, etaMinutes, round2 } = require('./pricing');
const { tripProgress, legView } = require('./routing');
const { HttpError } = require('../utils');
const { avatarUrl } = require('../middleware/auth');
const { petById } = require('./pets');

/** The First-Aid Bike treats the patient on the spot and never transports them. */
const BIKE = 'FIRST_AID_BIKE';

const ACTIVE = ['searching', 'accepted', 'arrived', 'picked_up'];

/** Full booking detail as seen by citizen/driver/admin. */
async function getBookingDetail(id) {
  const b = await one(
    `SELECT b.*, c.name AS category_name, c.code AS category_code, c.avg_speed_kmh, c.min_fare, c.max_fare, c.for_pets,
            cu.full_name AS citizen_name, cu.phone AS citizen_phone, cu.avatar_key AS citizen_avatar_key, cu.email LIKE ? AS is_simulated_patient,
            TIMESTAMPDIFF(SECOND, b.offered_at, NOW()) AS offer_age_sec,
            TIMESTAMPDIFF(MINUTE, b.completed_at, NOW()) AS completed_age_min
       FROM bookings b
       JOIN service_categories c ON c.id = b.category_id
       JOIN users cu ON cu.id = b.citizen_id
      WHERE b.id = ?`,
    [`%${config.demoDomain}`, id]
  );
  if (!b) return null;
  b.is_simulated_patient = !!b.is_simulated_patient;
  b.is_sos = !!b.is_sos;
  b.for_pets = !!b.for_pets;
  b.citizen_avatar_url = avatarUrl(b.citizen_avatar_key);
  delete b.citizen_avatar_key;
  b.is_active = ACTIVE.includes(b.status);
  // The patient's medical card and emergency contact, only while help is on the way.
  // Not on pet trips: the card is the owner's own, and the pet's driver has no need for it.
  b.medical = null;
  if (b.is_active && !b.for_pets) {
    const m = await one(
      `SELECT blood_group, allergies, medical_conditions, emergency_contact_name, emergency_contact_phone FROM users WHERE id = ?`,
      [b.citizen_id]
    );
    if (Object.values(m).some((v) => v)) b.medical = m;
  }
  // The saved pet's profile, for its driver, also only during the trip.
  b.pet = b.is_active && b.pet_id ? await petById(b.pet_id) : null;

  b.driver = null;
  b.route = null;
  if (b.driver_id) {
    const d = await one(
      `SELECT d.id, d.user_id, u.full_name AS name, u.phone, u.avatar_key, d.vehicle_number, d.current_lat AS lat, d.current_lng AS lng,
              d.location_updated_at, c.name AS category_name, u.email LIKE ? AS is_simulated
         FROM drivers d JOIN users u ON u.id = d.user_id JOIN service_categories c ON c.id = d.category_id
        WHERE d.id = ?`,
      [`%${config.demoDomain}`, b.driver_id]
    );
    if (d) {
      d.is_simulated = !!d.is_simulated;
      d.avatar_url = avatarUrl(d.avatar_key);
      delete d.avatar_key;
      const target = etaTarget(b);
      const onRoad = target && d.lat != null && b.status !== 'arrived' ? await tripProgress(b, d, target) : null;
      d.distance_km = onRoad ? onRoad.remaining_km
        : target && d.lat != null ? round2(haversineKm(d.lat, d.lng, target.lat, target.lng)) : null;
      d.eta_min = d.distance_km != null ? etaMinutes(d.distance_km, b) : null;
      // The road ahead of the driver, drawn on the map, and how far along it they are.
      if (onRoad) {
        b.route = legView(onRoad.leg);
        d.along_km = onRoad.along;
      }
    }
    b.driver = d;
  }
  b.report = await one('SELECT description, treatment_given, hospital_name, created_at FROM treatment_reports WHERE booking_id = ?', [id]);
  // Only set in demo mode: what happened to the patient in a simulated case.
  b.case = await one(
    `SELECT title, severity, patient_age, patient_gender, situation, vitals, equipment, care_steps, outcome
       FROM simulated_cases WHERE booking_id = ?`,
    [id]
  );
  // The latest emergency blood request for this trip, with the donors who answered.
  b.blood_request = await one('SELECT id, blood_group, hospital, units_needed, donors_alerted, alerted_at, status, created_at, closed_at FROM blood_requests WHERE booking_id = ? ORDER BY id DESC LIMIT 1', [id]);
  if (b.blood_request) {
    b.blood_request.donors = await query(
      `SELECT u.id AS donor_id, u.full_name AS name, u.phone, u.blood_group, u.email LIKE ? AS is_simulated, r.status, r.created_at
         FROM blood_responses r JOIN users u ON u.id = r.donor_id WHERE r.request_id = ? ORDER BY r.id`,
      [`%${config.demoDomain}`, b.blood_request.id]
    );
    for (const d of b.blood_request.donors) d.is_simulated = !!d.is_simulated;
  }
  // Latest payment attempt, and whether the trip is paid, being checked (UPI) or still due.
  b.payment = await one(
    `SELECT id, method, status, amount, reference, card_brand, card_last4, bank, is_test, created_at, verified_at
       FROM payments WHERE booking_id = ? ORDER BY (status = 'paid') DESC, (status = 'verifying') DESC, id DESC LIMIT 1`,
    [id]
  );
  b.invoice = await one('SELECT * FROM invoices WHERE booking_id = ?', [id]);
  b.service_changes = await query(
    `SELECT s.fee, s.created_at, f.name AS from_name, t.name AS to_name
       FROM service_changes s JOIN service_categories f ON f.id = s.from_category_id JOIN service_categories t ON t.id = s.to_category_id
      WHERE s.booking_id = ? ORDER BY s.id`,
    [id]
  );

  // First aid on the spot, optionally followed by a separate van booking to hospital.
  b.on_site_only = b.category_code === BIKE;
  b.parent = b.parent_booking_id
    ? await one('SELECT id, final_fare FROM bookings WHERE id = ?', [b.parent_booking_id])
    : null;
  b.transfer = b.on_site_only
    ? await one(`SELECT id, status FROM bookings WHERE parent_booking_id = ? AND status <> 'cancelled' ORDER BY id DESC LIMIT 1`, [id])
    : null;
  b.transfer_fee = config.hospitalTransferFee;
  b.payment_status = b.payment?.status === 'paid' ? 'paid' : b.payment?.status === 'verifying' ? 'verifying'
    : b.status === 'completed' && b.invoice ? 'due' : null;
  b.can_request_transfer =
    b.on_site_only && b.status === 'completed' && !b.transfer && b.completed_age_min < config.transferWindowMin;
  return b;
}

/** Where the driver is heading right now: pickup before boarding, destination after. */
function etaTarget(b) {
  if (['accepted', 'arrived'].includes(b.status)) return { lat: b.pickup_lat, lng: b.pickup_lng };
  if (b.status === 'picked_up' && b.drop_lat != null) return { lat: b.drop_lat, lng: b.drop_lng };
  return null;
}

/** Load a booking and check the user may see it. Returns { booking, as } where as is citizen|driver|admin. */
async function loadAuthorized(id, user) {
  const booking = await getBookingDetail(Number(id));
  if (!booking) throw new HttpError(404, 'Booking not found');
  if (booking.citizen_id === user.id) return { booking, as: 'citizen' };
  if (user.driver && (booking.driver_id === user.driver.id || booking.offered_driver_id === user.driver.id)) {
    return { booking, as: 'driver' };
  }
  if (user.is_admin) return { booking, as: 'admin' };
  throw new HttpError(404, 'Booking not found');
}

module.exports = { getBookingDetail, loadAuthorized, etaTarget, ACTIVE, BIKE };
