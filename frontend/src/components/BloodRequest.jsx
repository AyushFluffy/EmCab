import { useEffect, useState } from 'react';
import { get, post } from '../lib/api';
import { ago } from '../lib/format';
import { BLOOD } from './MedicalFields';

const STATUS = { offered: ['Can donate', 'chip-searching'], donated: ['Donated ✓', 'chip-completed'], not_needed: ['Not needed', ''] };

/** How many registered donors could give a group right now (a count only). */
function useDonorCount(group) {
  const [count, setCount] = useState(null);
  useEffect(() => {
    if (!group) return setCount(null);
    let stop = false;
    get(`/blood/donors/count?blood_group=${encodeURIComponent(group)}`).then((d) => !stop && setCount(d)).catch(() => !stop && setCount(null));
    return () => { stop = true; };
  }, [group]);
  return count;
}

/** On a trip: ask compatible donors for blood, see who answered, and record who donated. */
export default function BloodRequest({ b, reload }) {
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState(b.medical?.blood_group || '');
  const [units, setUnits] = useState(1);
  const [hospital, setHospital] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [msg, setMsg] = useState(null);
  const count = useDonorCount(open ? group : null);
  const last = b.blood_request;
  const r = last?.status === 'open' ? last : null;
  const allowed = b.is_active || (b.status === 'completed' && b.completed_age_min < 24 * 60);
  if (!allowed && !last) return null;

  const run = async (fn) => {
    setErr(null);
    setMsg(null);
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
  const mark = (d, status) => run(async () => {
    const res = await post(`/blood/requests/${r.id}/donors/${d.donor_id}`, { status });
    if (res.request_closed) setMsg('All units are donated, so the request is closed. Thank you, donors!');
  });

  if (r) {
    const given = r.donors.filter((d) => d.status === 'donated').length;
    return (
      <div className="blood">
        <div className="blood-head">
          <b className="grow">🩸 {r.blood_group} blood requested{r.hospital ? ` at ${r.hospital}` : ''}</b>
          <span className="chip chip-donor">{given} of {r.units_needed} unit{r.units_needed === 1 ? '' : 's'} donated</span>
        </div>
        <p className="muted small">
          {r.donors_alerted} registered donor{r.donors_alerted === 1 ? '' : 's'} alerted {ago(r.alerted_at || r.created_at)}. Call the donors below and tell them where to go.
          When someone has given blood, tap <b>Donated</b>.
        </p>
        {r.donors.length === 0 && <p className="small"><span className="spinner sm" /> Waiting for donors…</p>}
        {r.donors.map((d) => {
          const [label, cls] = STATUS[d.status] || STATUS.offered;
          return (
            <div key={d.donor_id} className="donor">
              <span className="chip chip-cancelled">{d.blood_group}</span>
              <span className="grow"><b>{d.name}</b> <span className={`chip ${cls}`}>{label}</span></span>
              {d.is_simulated ? <span className="muted tiny">simulated, no phone</span> : <a className="btn btn-sm btn-dark" href={`tel:${d.phone}`}>📞 {d.phone}</a>}
              {d.status !== 'donated' && (
                <span className="donor-actions">
                  <button className="btn btn-sm btn-red" disabled={busy} onClick={() => mark(d, 'donated')}>Donated</button>
                  {d.status === 'offered' && <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => mark(d, 'not_needed')}>Not needed</button>}
                </span>
              )}
            </div>
          );
        })}
        {err && <div className="alert alert-error small">{err}</div>}
        {msg && <div className="alert alert-ok small">{msg}</div>}
        <div className="btn-row">
          <button className="btn btn-sm btn-outline-red" disabled={busy} onClick={() => run(async () => {
            const res = await post(`/blood/requests/${r.id}/realert`);
            setMsg(res.donors_alerted ? `${res.donors_alerted} more donor${res.donors_alerted === 1 ? '' : 's'} alerted.` : 'Every available donor has already been alerted.');
          })}>🔔 Alert donors again</button>
          <button className="btn-link small" disabled={busy} onClick={() => run(async () => { await post(`/blood/requests/${r.id}/close`); setOpen(false); })}>Blood arranged? Close request</button>
        </div>
      </div>
    );
  }

  const summary = last && last.status === 'closed' && (
    <p className="muted small">
      🩸 Last blood request: {last.donors.filter((d) => d.status === 'donated').length} of {last.units_needed} unit{last.units_needed === 1 ? '' : 's'} donated
      {last.donors.some((d) => d.status === 'donated') ? ` by ${last.donors.filter((d) => d.status === 'donated').map((d) => d.name).join(', ')}` : ''}.
    </p>
  );
  if (!allowed) return summary || null;
  if (!open) return (
    <>
      {msg && <div className="alert alert-ok small">{msg}</div>}
      {summary}
      <button className="btn btn-outline-red btn-block" onClick={() => setOpen(true)}>🩸 Patient needs blood? Ask nearby donors</button>
    </>
  );
  return (
    <div className="blood">
      <b>🩸 Ask blood donors for help</b>
      <p className="muted small">EmCab alerts people who signed up as donors with a matching blood group and have not given blood in the last 90 days. The hospital still tests and approves every donation.</p>
      <div className="row2">
        <label>Patient's blood group
          <select value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">Choose</option>
            {BLOOD.map((g) => <option key={g}>{g}</option>)}
          </select>
        </label>
        <label>Units needed
          <select value={units} onChange={(e) => setUnits(Number(e.target.value))}>
            {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n} donor{n === 1 ? '' : 's'}</option>)}
          </select>
        </label>
      </div>
      <label>Hospital (optional)<input value={hospital} onChange={(e) => setHospital(e.target.value)} placeholder={b.drop_address || 'Where donors should go'} maxLength={160} /></label>
      {count && (
        <p className={`small ${count.eligible ? '' : 'text-red'}`}>
          {count.eligible
            ? <>👥 <b>{count.eligible}</b> registered donor{count.eligible === 1 ? '' : 's'} can give {count.blood_group} right now ({count.can_give.join(', ')}).</>
            : <>No registered donor can give {count.blood_group} right now. Send the request anyway: new donors see it on their Donate page, and you can alert again later.</>}
        </p>
      )}
      {err && <div className="alert alert-error small">{err}</div>}
      <div className="btn-row">
        <button className="btn btn-red grow" disabled={busy || !group} onClick={() => run(async () => {
          const res = await post('/blood/requests', { booking_id: b.id, blood_group: group, hospital, units_needed: units });
          setMsg(`${res.donors_alerted} donor${res.donors_alerted === 1 ? '' : 's'} alerted.`);
          setOpen(false);
        })}>
          {busy ? 'Sending…' : 'Alert donors'}
        </button>
        <button className="btn btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}
