import { useCallback, useEffect, useMemo, useState } from 'react';
import MapView from '../components/MapView';
import { Bill, Countdown, isLive, MedicineChip, Prescription, tookText } from '../components/MedicineBits';
import { get, post } from '../lib/api';
import { useAuth } from '../lib/auth';
import { dt, inr } from '../lib/format';
import { BENGALURU, getCurrentPosition } from '../lib/geo';
import { toReadableJpeg } from '../lib/photo';
import { useSocketEvent } from '../lib/socket';

function OrderForm({ info, onSent }) {
  const { user } = useAuth();
  const [image, setImage] = useState(null);
  const [form, setForm] = useState({ patient_name: user.full_name, address: '', allergies: user.allergies || '', notes: '' });
  const [point, setPoint] = useState(null);
  const [centerKey, setCenterKey] = useState(0);
  const [gps, setGps] = useState('Getting your location…');
  const [near, setNear] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const locate = useCallback(() => {
    setGps('Getting your location…');
    getCurrentPosition()
      .then((p) => { setPoint({ lat: p.lat, lng: p.lng }); setCenterKey((k) => k + 1); setGps(null); })
      .catch((e) => setGps(`${e.message} You can tap the map instead.`));
  }, []);
  useEffect(() => { locate(); }, [locate]);

  useEffect(() => {
    setNear(null);
    if (!point) return undefined;
    let stop = false;
    const load = () => get(`/medicines/availability?lat=${point.lat}&lng=${point.lng}`).then((d) => !stop && setNear(d)).catch(() => {});
    load();
    const t = setInterval(load, 20000);
    return () => { stop = true; clearInterval(t); };
  }, [point]);

  const markers = useMemo(() => (point ? [{ id: 'home', kind: 'pickup', label: 'D', ...point, draggable: true }] : []), [point]);

  const choose = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setErr(null);
    try {
      setImage(await toReadableJpeg(file));
    } catch (x) {
      setErr(x.message);
    }
  };
  const send = async (e) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      await post('/medicines', { ...form, ...point, image });
      onSent();
    } catch (x) {
      setErr(x.message);
      setBusy(false);
    }
  };

  return (
    <form className="card med-form" onSubmit={send}>
      <h2><span className="med-step">1</span>Your prescription</h2>
      {image && <img className="rx-preview" src={image} alt="Your prescription" />}
      <label className={`btn ${image ? 'btn-ghost' : 'btn-dark'} btn-block`}>{image ? 'Use another photo' : '📄 Upload or take a photo'}
        <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={choose} />
      </label>
      <p className="muted small">Make sure the doctor's name, the date and every medicine can be read.</p>
      <label>Patient's name<input value={form.patient_name} onChange={set('patient_name')} maxLength={120} required /></label>
      <label>Allergies <span className="muted small">Helps the pharmacist check</span><input value={form.allergies} onChange={set('allergies')} maxLength={255} placeholder="e.g. Penicillin" /></label>

      <h2><span className="med-step">2</span>Where to deliver</h2>
      <MapView className="med-map" center={point || BENGALURU} centerKey={centerKey} markers={markers}
        onClick={(lat, lng) => { if (!point) setCenterKey((k) => k + 1); setPoint({ lat, lng }); setGps(null); }} onDragEnd={(_, lat, lng) => setPoint({ lat, lng })} />
      <div className="hint">
        {gps || 'Drag the pin to your door.'} <button type="button" className="btn-link" onClick={locate}>Use my location</button>
      </div>
      {near && (near.pharmacies
        ? <div className="alert alert-ok">{near.pharmacies === 1 ? 'A pharmacy is' : `${near.pharmacies} pharmacies are`} open nearby. The nearest is {near.nearest_km} km away.</div>
        : <div className="alert alert-warn">No EmCab pharmacy is open within {info.radius_km} km of this place right now. Please go to a pharmacy near you.</div>)}
      <label>Address<input value={form.address} onChange={set('address')} maxLength={255} placeholder="Flat, building, street, landmark" required /></label>
      <label>Note for the pharmacy<input value={form.notes} onChange={set('notes')} maxLength={500} placeholder="e.g. Only the first two medicines" /></label>

      {err && <div className="alert alert-error">{err}</div>}
      <button className="btn btn-red btn-block btn-lg" disabled={busy || !image || !point || !near?.pharmacies}>{busy ? 'Sending…' : 'Send to the pharmacy'}</button>
      <p className="muted small">Nothing to pay yet. The pharmacist checks the prescription and sends you the price first. Only the pharmacy handling your order can see the photo.</p>
    </form>
  );
}

function LiveOrder({ o, info, reload }) {
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const act = async (what, body, ask) => {
    if (ask && !window.confirm(ask)) return;
    setErr(null);
    setBusy(true);
    try {
      await post(`/medicines/${o.id}/${what}`, body);
    } catch (e) {
      setErr(e.message);
    }
    await reload();
    setBusy(false);
  };
  return (
    <div className="card med-live">
      <div className="section-head"><h2>Order #{o.id}</h2><MedicineChip status={o.status} /></div>
      {o.status === 'requested' && <p><span className="spinner sm" /> {o.pharmacy_name ? <><b>{o.pharmacy_name}</b> ({o.distance_km} km away) is checking your prescription.</> : 'Finding a pharmacy…'}</p>}
      {o.status === 'quoted' && (
        <>
          <p><b>{o.pharmacy_name}</b> has checked your prescription. Compare this list with it before you accept.</p>
          <Bill o={o} />
          <button className="btn btn-red btn-block btn-lg" disabled={busy} onClick={() => act('confirm', { total: o.total })}>Accept and order · {inr(o.total)}</button>
          <p className="muted small">Pay the rider by cash or UPI. We aim to deliver within {info.target_min} minutes of this tap.</p>
        </>
      )}
      {['confirmed', 'on_the_way'].includes(o.status) && (
        <>
          <div className="med-clock"><Countdown at={o.due_at} /><span className="muted small">{o.status === 'confirmed' ? `${o.pharmacy_name} is packing your medicines` : `${o.rider_name} is bringing your medicines`}</span></div>
          {new Date(o.due_at) < new Date() && <div className="alert alert-warn">This is taking longer than we aimed for. Call {o.status === 'on_the_way' ? 'the rider' : 'the pharmacy'} to check.</div>}
          {o.status === 'on_the_way' && <div className="med-code"><span>Give this code to the rider once you have the medicines</span><b>{o.delivery_code}</b></div>}
          <Bill o={o} />
          <div className="btn-row">
            {o.status === 'on_the_way' && <a className="btn btn-dark" href={`tel:${o.rider_phone}`}>📞 Call rider</a>}
            <a className="btn btn-ghost" href={`tel:${o.pharmacy_phone}`}>📞 Call pharmacy</a>
            {o.status === 'on_the_way' && <button className="btn btn-ghost" disabled={busy} onClick={() => act('received', {}, 'Have you received all the medicines?')}>I have received it</button>}
          </div>
        </>
      )}
      {o.pharmacy_name && o.status !== 'requested' && <p className="muted small">Pharmacist: {o.pharmacist_name} · Drug licence {o.licence_number}</p>}
      {err && <div className="alert alert-error">{err}</div>}
      <details><summary className="small">Your prescription</summary><Prescription id={o.id} /></details>
      {o.status !== 'on_the_way' && <button className="btn-link small" disabled={busy} onClick={() => act('cancel', {}, 'Cancel this order?')}>Cancel order</button>}
    </div>
  );
}

export default function Medicines() {
  const [info, setInfo] = useState(null);
  const [err, setErr] = useState(null);
  const load = useCallback(() => get('/medicines').then((d) => { setInfo(d); setErr(null); }).catch((e) => setErr(e.message)), []);
  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);
  useSocketEvent('medicine:updated', load);

  const live = info?.orders.find(isLive);
  const past = info?.orders.filter((o) => !isLive(o)) || [];
  return (
    <div className="page narrow med-page">
      <h1>💊 Medicines</h1>
      <p className="muted">Send your prescription to a pharmacy nearby. {info && `We aim to deliver within ${info.target_min} minutes of you accepting the price.`}</p>
      <div className="alert alert-warn">Not for emergencies. If someone is very unwell, use SOS or call 108 or 112.</div>
      {err && <div className="alert alert-error">{err}</div>}
      {!info && !err && <div className="spinner" />}
      {live && <LiveOrder o={live} info={info} reload={load} />}
      {info && !live && past[0] && ['rejected', 'no_pharmacy', 'cancelled'].includes(past[0].status) && past[0].cancelled_by !== 'citizen' && Date.now() - new Date(past[0].created_at) < 3600000 && (
        <div className="alert alert-error">
          {past[0].status === 'no_pharmacy' ? 'No pharmacy nearby could take your last order. Please go to a pharmacy near you.' : `Your last order was not completed: ${past[0].reason}`}
        </div>
      )}
      {info && !live && <OrderForm info={info} onSent={load} />}
      {past.length > 0 && (
        <>
          <h2>Past orders</h2>
          <div className="list">
            {past.map((o) => (
              <details key={o.id} className="card med-past">
                <summary><span className="grow"><b>#{o.id}</b> {o.pharmacy_name || ''}<span className="muted small block">{dt(o.created_at)}</span></span><MedicineChip status={o.status} /></summary>
                {o.reason && <p className="small">{o.reason}</p>}
                {o.status === 'delivered' && <p className="small">{tookText(o)}</p>}
                <Bill o={o} />
                <Prescription id={o.id} />
              </details>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
