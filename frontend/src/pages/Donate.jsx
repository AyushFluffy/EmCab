import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { get, post } from '../lib/api';
import { useSocketEvent } from '../lib/socket';
import { ago } from '../lib/format';

const day = (s) => (s ? new Date(`${s}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in local time
const HISTORY = { offered: ['Offered to help', 'chip-searching'], donated: ['Donated ✓', 'chip-completed'], not_needed: ['Not needed', ''] };

/** For people who signed up as blood donors: their donor card, open requests they can help with, and history. */
export default function Donate() {
  const [data, setData] = useState(null);
  const [me, setMe] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(null);
  const [logDate, setLogDate] = useState('');
  const [logMsg, setLogMsg] = useState(null);
  const load = useCallback(() => Promise.all([get('/blood/requests'), get('/blood/me')])
    .then(([d, m]) => { setData(d); setMe(m); })
    .catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useSocketEvent('blood:request', load);
  useSocketEvent('blood:thanks', load);

  const help = async (id) => {
    setBusy(id);
    setErr(null);
    try {
      await post(`/blood/requests/${id}/respond`);
      await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(null);
    }
  };
  const logDonation = async (e) => {
    e.preventDefault();
    setLogMsg(null);
    try {
      await post('/blood/me/donation', { date: logDate });
      setLogDate('');
      setLogMsg({ type: 'ok', text: 'Saved. We will not alert you until your rest period is over.' });
      await load();
    } catch (e2) {
      setLogMsg({ type: 'error', text: e2.message });
    }
  };

  return (
    <div className="page">
      <h1>🩸 Donate blood</h1>
      {err && <div className="alert alert-error">{err}</div>}
      {!data && !err && <div className="spinner" />}
      {data && !data.donor && (
        <div className="empty">You are not signed up as a blood donor. Turn it on in <Link to="/profile">your profile</Link> and set your blood group.</div>
      )}
      {data?.donor && me && (
        <>
          <div className="donor-card">
            <div className="donor-group">{me.blood_group}</div>
            <div className="grow">
              <b>{me.eligible ? 'You can donate now' : `Resting until ${day(me.next_eligible_on)}`}</b>
              <div className="small muted">
                {me.donations_count} donation{me.donations_count === 1 ? '' : 's'} recorded · last given {me.last_donated_at ? day(me.last_donated_at) : 'never'}
              </div>
              <div className="tiny muted">Donors rest {me.gap_days} days between donations. While you rest, we do not send you alerts.</div>
            </div>
            {me.donations_count > 0 && <span className="chip chip-donor">❤️ {me.donations_count === 1 ? 'Life saver' : `${me.donations_count}× life saver`}</span>}
          </div>

          <h3 className="sheet-sub">Patients who need your group</h3>
          {!me.eligible && <div className="hint">You gave blood recently, so you cannot offer again until {day(me.next_eligible_on)}. Thank you for giving!</div>}
          {me.eligible && <p className="muted small">If you tap "I can donate", your name, phone number and blood group go to the patient's family and crew, and they will call you.</p>}
          {data.requests.length === 0 && <div className="empty">No one needs your blood group right now. We will alert you when someone does. Thank you!</div>}
          <div className="list">
            {data.requests.map((r) => (
              <div key={r.id} className="list-item">
                <div className="grow">
                  <b>{r.blood_group} blood needed{r.units_needed > 1 ? ` · ${r.units_needed} donors` : ''}</b>
                  <div className="small">{r.hospital ? `🏥 ${r.hospital}` : 'Hospital not given yet. The family will tell you when they call.'}</div>
                  <div className="muted tiny">Near {r.area.lat}, {r.area.lng} · {ago(r.created_at)}</div>
                </div>
                <div className="right">
                  {r.responded
                    ? <span className={`chip ${(HISTORY[r.my_status] || HISTORY.offered)[1]}`}>{(HISTORY[r.my_status] || HISTORY.offered)[0]}</span>
                    : <button className="btn btn-red btn-sm" disabled={!me.eligible || busy === r.id} onClick={() => help(r.id)}>{busy === r.id ? 'Sending…' : 'I can donate'}</button>}
                </div>
              </div>
            ))}
          </div>

          <h3 className="sheet-sub">Gave blood somewhere else?</h3>
          <form className="btn-row" onSubmit={logDonation}>
            <input type="date" required value={logDate} max={today()} onChange={(e) => setLogDate(e.target.value)} aria-label="Date you gave blood" />
            <button className="btn btn-dark" disabled={!logDate}>Log donation</button>
          </form>
          {logMsg && <div className={`alert alert-${logMsg.type} small`}>{logMsg.text}</div>}

          {me.history.length > 0 && (
            <>
              <h3 className="sheet-sub">Your history</h3>
              <div className="list">
                {me.history.map((h, i) => {
                  const [label, cls] = HISTORY[h.status] || HISTORY.offered;
                  return (
                    <div key={i} className="list-item">
                      <div className="grow">
                        <b>{h.blood_group} request</b>{h.hospital ? <span className="small"> · {h.hospital}</span> : null}
                        <div className="muted tiny">{ago(h.created_at)}</div>
                      </div>
                      <span className={`chip ${cls}`}>{label}</span>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
