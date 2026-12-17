/**
 * Driver earnings: drivers keep DRIVER_SHARE_PCT (default 70%) of each completed trip's fare and EmCab
 * keeps the rest. Trips not yet in a payout are what EmCab owes the driver.
 */
const config = require('../config/env');
const { query, one } = require('../config/db');
const { decrypt } = require('./secrets');

const round2 = (n) => Math.round(Number(n) * 100) / 100;

/** Split a total of fares into the driver's part and EmCab's commission (they always add up to gross). */
function split(gross) {
  const g = round2(gross);
  const amount = round2((g * config.driverSharePct) / 100);
  return { gross: g, amount, commission: round2(g - amount) };
}

// Completed, billed trips of a driver that no payout has settled yet.
const UNPAID = `status = 'completed' AND final_fare IS NOT NULL AND payout_id IS NULL`;

async function unpaidTrips(driverId) {
  return query(
    `SELECT b.id, b.completed_at, b.final_fare, c.name AS category_name, u.full_name AS citizen_name
       FROM bookings b JOIN service_categories c ON c.id = b.category_id JOIN users u ON u.id = b.citizen_id
      WHERE b.driver_id = ? AND b.${UNPAID} ORDER BY b.completed_at`,
    [driverId]
  );
}

/** One driver's totals: everything earned, paid so far, and still due. */
async function earnings(driverId) {
  const all = await one(
    `SELECT COUNT(*) AS trips, COALESCE(SUM(final_fare),0) AS gross,
            COALESCE(SUM(CASE WHEN payout_id IS NULL THEN final_fare END),0) AS due_gross,
            COALESCE(SUM(payout_id IS NULL),0) AS due_trips
       FROM bookings WHERE driver_id = ? AND status = 'completed' AND final_fare IS NOT NULL`,
    [driverId]
  );
  const paid = await one('SELECT COALESCE(SUM(amount),0) AS amount, MAX(created_at) AS last_at FROM driver_payouts WHERE driver_id = ?', [driverId]);
  const due = split(all.due_gross);
  return {
    share_pct: config.driverSharePct,
    trips: Number(all.trips),
    gross: round2(all.gross),
    earned: round2(round2(paid.amount) + due.amount),
    paid: round2(paid.amount),
    last_paid_at: paid.last_at,
    due_trips: Number(all.due_trips),
    due_gross: due.gross,
    due: due.amount,
  };
}

/**
 * A driver's saved bank account from a drivers row. The full account number is only included when
 * `full` (the admin sending a payout); everywhere else it is masked to the last 4 digits.
 */
function bankView(d, full = false) {
  if (!d.bank_account_enc) return null;
  const b = { holder: d.bank_holder, bank_name: d.bank_name, ifsc: d.bank_ifsc, last4: d.bank_last4, updated_at: d.bank_updated_at };
  if (full) {
    b.account_number = decrypt(d.bank_account_enc);
    if (!b.account_number) b.unreadable = true;
  }
  return b;
}

const BANK_COLS = 'd.bank_holder, d.bank_name, d.bank_ifsc, d.bank_account_enc, d.bank_last4, d.bank_updated_at';

module.exports = { round2, split, UNPAID, unpaidTrips, earnings, bankView, BANK_COLS };
