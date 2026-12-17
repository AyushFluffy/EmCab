import { useState } from 'react';
import { post } from '../lib/api';
import { BLOOD } from './MedicalFields';

/** On a trip: ask compatible donors for blood, then see who answered. */
export default function BloodRequest({ b, reload }) {
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState(b.medical?.blood_group || '');
  const [hospital, setHospital] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [sent, setSent] = useState(null);
  const r = b.blood_request?.status === 'open' ? b.blood_request : null;
  const allowed = b.is_active || (b.status === 'completed' && b.completed_age_min < 24 * 60);
  if (!allowed && !r) return null;

  const run = async (fn) => {
    setErr(null);
    setBusy(true);
    try {
      await fn();
      await reload();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (r) {
    return (
      <div className="blood">
        <b>🩸 {r.blood_group} blood requested{r.hospital ? ` at ${r.hospital}` : ''}</b>
        <p className="muted small">{sent != null ? `${sent} registered donor${sent === 1 ? '' : 's'} alerted. ` : ''}Donors who can help appear here. Call them and tell them where to go.</p>
        {r.donors.length === 0 && <p className="small"><span className="spinner sm" /> Waiting for donors…</p>}
        {r.donors.map((d, i) => (
          <div key={i} className="donor">
            <span className="chip chip-cancelled">{d.blood_group}</span>
            <b className="grow">{d.name}</b>
            {d.is_simulated ? <span className="muted tiny">simulated donor, no phone</span> : <a className="btn btn-sm btn-dark" href={`tel:${d.phone}`}>📞 {d.phone}</a>}
          </div>
        ))}
        {err && <div className="alert alert-error small">{err}</div>}
        <button className="btn-link small" disabled={busy} onClick={() => run(async () => { await post(`/blood/requests/${r.id}/close`); setSent(null); setOpen(false); })}>Blood arranged? Close request</button>
      </div>
    );
  }
  if (!open) return <button className="btn btn-outline-red btn-block" onClick={() => setOpen(true)}>🩸 Patient needs blood? Ask nearby donors</button>;
  return (
    <div className="blood">
      <b>🩸 Ask blood donors for help</b>
      <p className="muted small">EmCab alerts people who signed up as donors with a matching blood group. The hospital still tests and approves every donation.</p>
      <div className="row2">
        <label>Patient's blood group
          <select value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">Choose</option>
            {BLOOD.map((g) => <option key={g}>{g}</option>)}
          </select>
        </label>
        <label>Hospital (optional)<input value={hospital} onChange={(e) => setHospital(e.target.value)} placeholder={b.drop_address || 'Where donors should go'} maxLength={160} /></label>
      </div>
      {err && <div className="alert alert-error small">{err}</div>}
      <div className="btn-row">
        <button className="btn btn-red grow" disabled={busy || !group} onClick={() => run(async () => setSent((await post('/blood/requests', { booking_id: b.id, blood_group: group, hospital })).donors_alerted))}>
          {busy ? 'Sending…' : 'Alert donors'}
        </button>
        <button className="btn btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}
