import { useCallback, useEffect, useRef, useState } from 'react';
import { Bill, Countdown, isLive, MedicineChip, Prescription, tookText } from '../components/MedicineBits';
import { get, patch, post } from '../lib/api';
import { beep } from '../lib/beep';
import { directionsUrl, dt, inr } from '../lib/format';
import { useSocketEvent } from '../lib/socket';

const EMPTY = { name: '', qty: '', price: '' };

function QuoteForm({ o, busy, act }) {
  const [items, setItems] = useState([EMPTY]);
  const [checked, setChecked] = useState(false);
  const set = (n, k) => (e) => setItems((l) => l.map((i, x) => (x === n ? { ...i, [k]: e.target.value } : i)));
  const sum = items.reduce((n, i) => n + (Number(i.price) || 0), 0) + Number(o.delivery_fee);
  const reject = () => {
    const reason = window.prompt('Why can this prescription not be used? The patient will see this.');
    if (reason?.trim()) act('reject', { reason });
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); act('quote', { items, checked }); }}>
      <h3>Medicines you will send</h3>
      {items.map((i, n) => (
        <div key={n} className="med-item">
          <input aria-label="Medicine and strength" placeholder="Medicine and strength" value={i.name} onChange={set(n, 'name')} maxLength={120} required />
          <input aria-label="Quantity" type="number" inputMode="numeric" min="1" max="500" placeholder="Qty" value={i.qty} onChange={set(n, 'qty')} required />
          <input aria-label="Price in rupees for all of them" type="number" inputMode="decimal" min="0.01" step="0.01" placeholder="₹ total" value={i.price} onChange={set(n, 'price')} required />
          <button type="button" className="btn-link" aria-label="Remove this medicine" disabled={items.length === 1} onClick={() => setItems((l) => l.filter((_, x) => x !== n))}>×</button>
        </div>
      ))}
      <button type="button" className="btn btn-sm btn-ghost" onClick={() => setItems((l) => [...l, EMPTY])}>+ Add medicine</button>
      <label className="check"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
        <span>The pharmacist has checked the patient's name, doctor, date, doses and allergies, and these medicines may be sold on this prescription.</span>
      </label>
      <button className="btn btn-red btn-block" disabled={busy || !checked}>Send price · {inr(sum)} with delivery</button>
      <div className="btn-row">
        <button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={() => act('pass')}>Not in stock, try another pharmacy</button>
        <button type="button" className="btn btn-sm btn-outline-red" disabled={busy} onClick={reject}>Prescription not valid</button>
      </div>
    </form>
  );
}

function OrderCard({ o, reload }) {
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [rider, setRider] = useState({ rider_name: '', rider_phone: '' });
  const [code, setCode] = useState('');
  const act = async (what, body) => {
    setErr(null);
    setBusy(true);
    try {
      await post(`/pharmacy/orders/${o.id}/${what}`, body);
    } catch (e) {
      setErr(e.message);
    }
    await reload();
    setBusy(false);
  };
  const cancel = () => {
    const reason = window.prompt('Why are you cancelling? The patient will see this.');
    if (reason?.trim()) act('cancel', { reason });
  };
  return (
    <div className="card med-order">
      <div className="section-head">
        <h2>#{o.id} · {o.patient_name}</h2>
        <MedicineChip status={o.status} />
      </div>
      {o.status === 'requested' && <p className="small">Answer in time or it goes to another pharmacy: <Countdown at={o.respond_by} late="over" /></p>}
      {['confirmed', 'on_the_way'].includes(o.status) && <p>Deliver by {new Date(o.due_at).toLocaleTimeString('en-IN', { timeStyle: 'short' })}: <Countdown at={o.due_at} /></p>}
      <Prescription id={o.id} />
      {o.allergies && <div className="alert alert-error"><b>Allergies:</b> {o.allergies}</div>}
      {o.notes && <p className="small"><b>Note:</b> {o.notes}</p>}
      <p className="small">📍 {o.address} <span className="muted">({o.distance_km} km)</span> <a href={directionsUrl(o)} target="_blank" rel="noreferrer">Directions</a></p>
      {o.citizen_phone && <p className="small">📞 {o.citizen_name}: <a href={`tel:${o.citizen_phone}`}>{o.citizen_phone}</a></p>}
      <Bill o={o} />
      {o.status === 'requested' && <QuoteForm o={o} busy={busy} act={act} />}
      {o.status === 'quoted' && <p className="muted">Waiting for the patient to accept. Don't send anything yet.</p>}
      {o.status === 'confirmed' && (
        <form onSubmit={(e) => { e.preventDefault(); act('dispatch', rider); }}>
          <div className="row2">
            <label>Rider's name<input value={rider.rider_name} onChange={(e) => setRider({ ...rider, rider_name: e.target.value })} maxLength={120} required /></label>
            <label>Rider's phone<input type="tel" value={rider.rider_phone} onChange={(e) => setRider({ ...rider, rider_phone: e.target.value })} maxLength={20} required /></label>
          </div>
          <button className="btn btn-red btn-block" disabled={busy}>Packed, rider is leaving</button>
        </form>
      )}
      {o.status === 'on_the_way' && (
        <form onSubmit={(e) => { e.preventDefault(); act('deliver', { code }); }}>
          <p className="small">{o.rider_name} ({o.rider_phone}) collects {inr(o.total)}, then asks for the code in the patient's app.</p>
          <label>Delivery code<input inputMode="numeric" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 4))} required /></label>
          <button className="btn btn-red btn-block" disabled={busy || code.length !== 4}>Mark as delivered</button>
        </form>
      )}
      {err && <div className="alert alert-error">{err}</div>}
      {['quoted', 'confirmed', 'on_the_way'].includes(o.status) && <button className="btn-link small" disabled={busy} onClick={cancel}>Cancel this order</button>}
    </div>
  );
}

export default function Pharmacy() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const seen = useRef(new Set());
  const load = useCallback(() => get('/pharmacy/orders').then((d) => {
    const fresh = d.orders.filter((o) => ['requested', 'confirmed'].includes(o.status)).map((o) => `${o.id}-${o.status}`);
    if (fresh.some((k) => !seen.current.has(k))) beep();
    seen.current = new Set(fresh);
    setData(d);
    setErr(null);
  }).catch((e) => setErr(e.message)), []);
  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);
  useSocketEvent('medicine:updated', load);

  const toggle = async () => {
    setBusy(true);
    try {
      await patch('/pharmacy/status', { is_open: !data.pharmacy.is_open });
      await load();
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
  };

  if (!data) return <div className="page">{err ? <div className="alert alert-error">{err}</div> : <div className="spinner" />}</div>;
  const live = data.orders.filter(isLive);
  const past = data.orders.filter((o) => !isLive(o));
  return (
    <div className="page">
      <div className="section-head">
        <div><h1>{data.pharmacy.name}</h1><span className="muted">{data.pharmacy.is_open ? 'Open: new prescriptions come to you' : 'Closed: you get no new prescriptions'}</span></div>
        <button className={`btn ${data.pharmacy.is_open ? 'btn-ghost' : 'btn-red'}`} disabled={busy} onClick={toggle}>{data.pharmacy.is_open ? 'Close counter' : 'Open counter'}</button>
      </div>
      {err && <div className="alert alert-error">{err}</div>}
      {live.length === 0 && <div className="empty">{data.pharmacy.is_open ? 'Waiting for prescriptions. Keep this page open; you will hear a tone.' : 'Open the counter to start.'}</div>}
      <div className="pets">{live.map((o) => <OrderCard key={o.id} o={o} reload={load} />)}</div>
      {past.length > 0 && (
        <>
          <h2>Earlier orders</h2>
          <div className="list">
            {past.map((o) => (
              <div key={o.id} className="list-item">
                <div className="grow"><b>#{o.id} · {o.patient_name}</b><div className="muted small">{dt(o.created_at)}{o.status === 'delivered' ? ` · ${tookText(o)}` : ''}{o.reason ? ` · ${o.reason}` : ''}</div></div>
                <div className="right"><MedicineChip status={o.status} />{o.status === 'delivered' && <div className="price">{inr(o.total)}</div>}</div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
