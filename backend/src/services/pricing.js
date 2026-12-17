const config = require('../config/env');

const R = 6371; // earth radius km
const toRad = (d) => (d * Math.PI) / 180;

/** Great-circle distance in km. */
function haversineKm(lat1, lng1, lat2, lng2) {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** SQL expression for haversine distance (km) from a point given as ?,? params (lat, lng, lat). */
const SQL_DISTANCE = (latCol, lngCol) =>
  `(2 * 6371 * ASIN(SQRT(POW(SIN(RADIANS(${latCol} - ?) / 2), 2) + COS(RADIANS(?)) * COS(RADIANS(${latCol})) * POW(SIN(RADIANS(${lngCol} - ?) / 2), 2))))`;

const round2 = (n) => Math.round(n * 100) / 100;

function isNight(date = new Date()) {
  const h = date.getHours();
  return h >= 22 || h < 6;
}

function etaMinutes(km, category) {
  const speed = Number(category.avg_speed_kmh) || 35;
  return Math.max(1, Math.round((km / speed) * 60));
}

/**
 * Compute a fare from distance (km) and duration (minutes) for a category.
 * Returns the full breakdown used for both estimates and invoices.
 */
function computeFare(category, km, minutes, { at = new Date(), changeFee = 0 } = {}) {
  const base = Number(category.base_fare);
  const distanceCharge = round2(Number(category.per_km) * km);
  const timeCharge = round2(Number(category.per_min) * minutes);
  const nightMultiplier = isNight(at) ? config.nightMultiplier : 1;
  // Fares are charged in whole rupees.
  const subtotal = Math.round((base + distanceCharge + timeCharge) * nightMultiplier);
  const clamped = Math.round(Math.min(Math.max(subtotal, Number(category.min_fare)), Number(category.max_fare)));
  const bandAdjustment = round2(clamped - subtotal);
  return {
    distance_km: round2(km),
    duration_min: round2(minutes),
    base_fare: round2(base),
    distance_charge: distanceCharge,
    time_charge: timeCharge,
    night_multiplier: nightMultiplier,
    subtotal,
    band_adjustment: bandAdjustment,
    change_fee: round2(changeFee),
    total: round2(clamped + changeFee),
  };
}

/** A fixed price (hospital transfer after first aid): distance and time are recorded but not charged. */
function flatFare(amount, km, minutes) {
  return {
    distance_km: round2(km),
    duration_min: round2(minutes),
    base_fare: round2(amount),
    distance_charge: 0,
    time_charge: 0,
    night_multiplier: 1,
    subtotal: round2(amount),
    band_adjustment: 0,
    change_fee: 0,
    total: round2(amount),
  };
}

/** Estimate: approach distance (driver -> pickup) + trip (pickup -> drop). */
function estimate(category, { pickup, drop, driverPos }) {
  const approachKm = driverPos ? haversineKm(driverPos.lat, driverPos.lng, pickup.lat, pickup.lng) : 0;
  const tripKm = drop ? haversineKm(pickup.lat, pickup.lng, drop.lat, drop.lng) : 0;
  const km = approachKm + tripKm;
  const minutes = (km / (Number(category.avg_speed_kmh) || 35)) * 60;
  return { approachKm: round2(approachKm), tripKm: round2(tripKm), ...computeFare(category, km, minutes) };
}

module.exports = { haversineKm, SQL_DISTANCE, computeFare, flatFare, estimate, etaMinutes, isNight, round2 };
