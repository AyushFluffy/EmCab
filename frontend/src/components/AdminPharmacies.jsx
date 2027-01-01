import { useCallback, useEffect, useMemo, useState } from 'react';
import MapView from './MapView';
import { get, patch, post } from '../lib/api';
import { BENGALURU } from '../lib/geo';

const EMPTY = { email: '', name: '', licence_number: '', pharmacist_name: '', phone: '', address: '', licence_checked: false };

export default function AdminPharmacies() {
  const [rows, setRows] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [point, setPoint] = useState(null);
  const [centerKey, setCenterKey] = useState(0);
  const [err, setErr] = useState(null);
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => get('/admin/pharmacies').then((d) => setRows(d.pharmacies)).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const markers = useMemo(() => (point ? [{ id: 'p', kind: 'pickup', label: 'P', ...point, draggable: true }] : []), [point]);

  const run = async (fn, ok) => {
    setErr(null);
    setDone(null);
    setBusy(true);
    try {
      await fn();
      setDone(ok);
      await load();
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
  };
  const add = (e) => {
    e.preventDefault();
    run(async () => {
      await post('/admin/pharmacies', { ...form, ...point });
      setForm(EMPTY);
      setPoint(null);
    }, 'Pharmacy added. It can now open its counter.');
  };

  return (
    <div>
      {err && <div className="alert alert-error">{err}</div>}
      {done && <div className="alert alert-ok">{done}</div>}
      {rows && (rows.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Pharmacy</th><th>Licence</th><th>Account</th><th>Counter</th><th>Orders</th><th>On time</th><th /></tr></thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td><b>{p.name}</b><div className="muted small">{p.address}</div></td>
                  <td>{p.licence_number}<div className="muted small">{p.pharmacist_name}</div></td>
                  <td>{p.owner_email}<div className="muted small">{p.phone}</div></td>
                  <td><span className={`chip chip-${!p.is_active ? 'cancelled' : p.is_open ? 'completed' : 'closed'}`}>{!p.is_active ? 'Blocked' : p.is_open ? 'Open' : 'Closed'}</span></td>
                  <td>{p.delivered} delivered<div className="muted small">{p.active} in progress</div></td>
                  <td>{p.delivered ? `${Math.round((100 * p.on_time) / p.delivered)}%` : '—'}</td>
                  <td><button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => run(() => patch(`/admin/pharmacies/${p.id}`, { is_active: !p.is_active }), 'Saved')}>{p.is_active ? 'Block' : 'Unblock'}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <div className="empty">No pharmacies yet. Medicine orders start working once you add one and it opens its counter.</div>)}

      <form className="card med-add" onSubmit={add}>
        <h2>Add a pharmacy</h2>
        <p className="muted small">The pharmacy signs up first as a normal user. Check its retail drug licence and pharmacist yourself before adding it.</p>
        <div className="row2">
          <label>Email of its EmCab account<input type="email" value={form.email} onChange={set('email')} required /></label>
          <label>Pharmacy name<input value={form.name} onChange={set('name')} maxLength={120} required /></label>
          <label>Drug licence number<input value={form.licence_number} onChange={set('licence_number')} maxLength={60} required /></label>
          <label>Registered pharmacist<input value={form.pharmacist_name} onChange={set('pharmacist_name')} maxLength={120} required /></label>
          <label>Phone<input type="tel" value={form.phone} onChange={set('phone')} maxLength={20} required /></label>
          <label>Address<input value={form.address} onChange={set('address')} maxLength={255} required /></label>
        </div>
        <MapView className="med-map" center={point || BENGALURU} centerKey={centerKey} markers={markers}
          onClick={(lat, lng) => { if (!point) setCenterKey((k) => k + 1); setPoint({ lat, lng }); }} onDragEnd={(_, lat, lng) => setPoint({ lat, lng })} />
        <div className="hint">{point ? 'Drag the pin to the shop door.' : 'Tap the map where the shop is.'}</div>
        <label className="check"><input type="checkbox" checked={form.licence_checked} onChange={(e) => setForm((f) => ({ ...f, licence_checked: e.target.checked }))} /><span>I have checked this pharmacy's drug licence and its registered pharmacist.</span></label>
        <button className="btn btn-dark" disabled={busy || !point || !form.licence_checked}>Add pharmacy</button>
      </form>
    </div>
  );
}
