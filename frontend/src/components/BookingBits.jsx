import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { inr, dt, STATUS_LABEL } from '../lib/format';
import { SeverityChip } from './CaseCard';

const STEPS = ['searching', 'accepted', 'arrived', 'picked_up', 'completed'];

// The First-Aid Bike treats the patient on the spot, so it has no "patient on board" step.
const label = (status, onSite, pet) => {
  if (onSite && status === 'arrived') return 'Giving first aid';
  if (pet && status === 'picked_up') return 'Pet on board';
  return STATUS_LABEL[status] || status;
};

export function StatusChip({ status, onSite = false, pet = false }) {
  return <span className={`chip chip-${status}`}>{label(status, onSite, pet)}</span>;
}

export function Stepper({ status, onSite = false, pet = false }) {
  const steps = onSite ? STEPS.filter((s) => s !== 'picked_up') : STEPS;
  const idx = steps.indexOf(status);
  if (idx < 0) return null;
  return (
    <ol className="stepper">
      {steps.map((s, i) => (
        <li key={s} className={i < idx ? 'done' : i === idx ? 'now' : ''}>
          <span />
          <em>{label(s, onSite, pet)}</em>
        </li>
      ))}
    </ol>
  );
}

const PAY_LABEL = { paid: '✅ Paid', verifying: '⏳ UPI payment being checked', due: 'Payment due' };

/** Paid / being checked / Pay now, under the invoice. */
function PayStatus({ booking: b }) {
  const { user } = useAuth();
  if (!b.payment_status || b.is_simulated_patient) return null;
  const mine = user?.id === b.citizen_id;
  return (
    <div className={`pay-status pay-${b.payment_status}`}>
      <b>{PAY_LABEL[b.payment_status]}</b>
      {b.payment_status === 'paid' && <span className="muted small">{b.payment.method === 'card' ? `Card •••• ${b.payment.card_last4}` : b.payment.method === 'upi' ? 'UPI' : b.payment.bank}{b.payment.is_test ? ' · test' : ''}</span>}
      {b.payment_status === 'due' && mine && <Link className="btn btn-red btn-sm" to={`/pay/${b.id}`}>Pay {inr(b.invoice.total)}</Link>}
      {b.payment_status !== 'due' && mine && <Link className="small" to={`/pay/${b.id}`}>Receipt</Link>}
    </div>
  );
}

export function Invoice({ invoice, booking }) {
  if (!invoice) return null;
  const rows = booking.flat_fare != null ? [['Hospital transfer (fixed price)', invoice.base_fare]] : [
    ['Base fare', invoice.base_fare],
    [`Distance (${invoice.distance_km} km)`, invoice.distance_charge],
    [`Time (${Math.round(invoice.duration_min)} min)`, invoice.time_charge],
  ];
  return (
    <div className="invoice">
      <div className="invoice-head">
        <div>
          <b>Invoice</b>
          <div className="muted tiny mono">{invoice.invoice_number}</div>
        </div>
        <div className="muted tiny right">{dt(invoice.created_at)}<br />{booking.category_name}</div>
      </div>
      {(booking.case || booking.report) && (
        <div className="invoice-case">
          <div className="case-head">
            <b>{booking.case?.title || 'What happened'}</b>
            <SeverityChip severity={booking.case?.severity} />
          </div>
          {booking.case && <p><span>What happened</span>{booking.case.situation}</p>}
          {booking.report?.treatment_given && <p><span>Care given</span>{booking.report.treatment_given}</p>}
          {booking.report && <p><span>Result</span>{booking.report.description}</p>}
          {booking.report?.hospital_name && <p><span>Handed over at</span>{booking.report.hospital_name}</p>}
          {booking.case && <p className="muted tiny">Simulated case for this demo, not a real medical record.</p>}
        </div>
      )}
      <table>
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k}><td>{k}</td><td>{inr(v)}</td></tr>
          ))}
          {Number(invoice.night_multiplier) !== 1 && (
            <tr><td>Night surcharge</td><td>×{invoice.night_multiplier}</td></tr>
          )}
          {Math.abs(Number(invoice.band_adjustment)) >= 1 && (
            <tr><td>Service band adjustment <span className="muted tiny">({inr(booking.min_fare)}–{inr(booking.max_fare)})</span></td><td>{inr(invoice.band_adjustment)}</td></tr>
          )}
          {Number(invoice.change_fee) > 0 && (
            <tr><td>Service change fee</td><td>{inr(invoice.change_fee)}</td></tr>
          )}
          <tr className="total"><td>Total</td><td>{inr(invoice.total)}</td></tr>
          {booking.parent && (
            <tr><td className="muted">With first aid ({inr(booking.parent.final_fare)}, billed separately)</td><td>{inr(Number(invoice.total) + Number(booking.parent.final_fare))}</td></tr>
          )}
        </tbody>
      </table>
      <PayStatus booking={booking} />
    </div>
  );
}

/** The patient's medical card and emergency contact, for the crew during a trip. */
export function Medical({ m }) {
  if (!m) return null;
  return (
    <div className="medical">
      <b>🩺 Patient medical card</b>
      <div className="kv">
        {m.blood_group && <div><span>Blood group</span><b>{m.blood_group}</b></div>}
        {m.allergies && <div><span>Allergies</span><b>{m.allergies}</b></div>}
        {m.medical_conditions && <div><span>Conditions</span><b>{m.medical_conditions}</b></div>}
        {m.emergency_contact_phone && (
          <div><span>Emergency contact</span><b>{m.emergency_contact_name} · <a href={`tel:${m.emergency_contact_phone}`}>{m.emergency_contact_phone}</a></b></div>
        )}
      </div>
    </div>
  );
}
