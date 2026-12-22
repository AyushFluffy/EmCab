import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { get } from '../lib/api';
import { StatusChip } from '../components/BookingBits';
import { SeverityChip } from '../components/CaseCard';
import Vehicle from '../components/Vehicle';
import { dt, inr, isPet } from '../lib/format';

export default function History() {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState(null);

  useEffect(() => {
    get('/bookings').then((d) => setRows(d.bookings)).catch((e) => setErr(e.message));
  }, []);

  return (
    <div className="page">
      <h1>Your bookings</h1>
      {err && <div className="alert alert-error">{err}</div>}
      {!rows && !err && <div className="spinner" />}
      {rows && rows.length === 0 && (
        <div className="empty">No bookings yet. <Link to="/book">Book an ambulance</Link></div>
      )}
      <div className="list">
        {rows?.map((b) => (
          <Link key={b.id} to={`/booking/${b.id}`} className="list-item">
            <span className="veh-slot"><Vehicle code={b.category_code} /></span>
            <div className="grow">
              <b>{b.category_name}</b> <span className="muted small">#{b.id}{b.parent_booking_id ? ` · hospital transfer after #${b.parent_booking_id}` : ''}</span>
              <div className="muted small">{dt(b.created_at)}{b.driver_name ? ` · ${b.driver_name}` : ''}</div>
              {b.case_title && <div className="small case-line">{b.case_title} <SeverityChip severity={b.case_severity} /></div>}
              {b.pickup_address && <div className="muted tiny">{b.pickup_address}{b.drop_address ? ` → ${b.drop_address}` : ''}</div>}
            </div>
            <div className="right">
              <StatusChip status={b.status} onSite={b.category_code === 'FIRST_AID_BIKE'} pet={isPet(b.category_code)} />
              <div className="price">{inr(b.final_fare ?? b.estimated_fare)}</div>
              {b.payment_status === 'paid' && <span className="chip chip-completed">Paid</span>}
              {b.payment_status === 'verifying' && <span className="chip chip-searching">Checking UPI</span>}
              {b.payment_status === 'due' && <span className="chip chip-cancelled">Pay now</span>}
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
