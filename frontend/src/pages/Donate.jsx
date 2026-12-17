import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { get, post } from '../lib/api';
import { useSocketEvent } from '../lib/socket';
import { ago } from '../lib/format';

/** For people who signed up as blood donors: open requests they can help with. */
export default function Donate() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(null);
  const load = useCallback(() => get('/blood/requests').then(setData).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useSocketEvent('blood:request', load);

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

  return (
    <div className="page">
      <h1>🩸 Donate blood</h1>
      {err && <div className="alert alert-error">{err}</div>}
      {!data && !err && <div className="spinner" />}
      {data && !data.donor && (
        <div className="empty">You are not signed up as a blood donor. Turn it on in <Link to="/profile">your profile</Link> and set your blood group.</div>
      )}
      {data?.donor && (
        <>
          <p className="muted">You are a <b>{data.blood_group}</b> donor. These patients need a group you can give. If you tap "I can donate", your name, phone number and blood group go to the patient's family and crew, and they will call you.</p>
          {data.requests.length === 0 && <div className="empty">No one needs your blood group right now. We will alert you when someone does. Thank you!</div>}
          <div className="list">
            {data.requests.map((r) => (
              <div key={r.id} className="list-item">
                <div className="grow">
                  <b>{r.blood_group} blood needed</b>
                  <div className="small">{r.hospital ? `🏥 ${r.hospital}` : 'Hospital not given yet. The family will tell you when they call.'}</div>
                  <div className="muted tiny">Near {r.area.lat}, {r.area.lng} · {ago(r.created_at)}</div>
                </div>
                <div className="right">
                  {r.responded
                    ? <span className="chip chip-completed">You offered to help</span>
                    : <button className="btn btn-red btn-sm" disabled={busy === r.id} onClick={() => help(r.id)}>{busy === r.id ? 'Sending…' : 'I can donate'}</button>}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
