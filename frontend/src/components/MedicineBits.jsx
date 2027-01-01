import { useEffect, useState } from 'react';
import { API_URL, getToken } from '../lib/api';
import { inr } from '../lib/format';

const LABEL = {
  requested: 'Pharmacy is checking', quoted: 'Price ready', confirmed: 'Being packed', on_the_way: 'On the way',
  delivered: 'Delivered', rejected: 'Prescription not accepted', cancelled: 'Cancelled', no_pharmacy: 'No pharmacy available',
};
const TONE = {
  requested: 'searching', quoted: 'searching', confirmed: 'accepted', on_the_way: 'accepted',
  delivered: 'completed', rejected: 'cancelled', cancelled: 'cancelled', no_pharmacy: 'cancelled',
};
export const isLive = (o) => ['requested', 'quoted', 'confirmed', 'on_the_way'].includes(o.status);

export const MedicineChip = ({ status }) => <span className={`chip chip-${TONE[status]}`}>{LABEL[status]}</span>;

/** The prescription needs a login, so it is fetched instead of linked. */
export function Prescription({ id }) {
  const [src, setSrc] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => {
    let url;
    let gone = false;
    fetch(`${API_URL}/api/medicines/${id}/prescription`, { headers: { Authorization: `Bearer ${getToken()}` } })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('The prescription could not be loaded'))))
      .then((b) => {
        if (gone) return;
        url = URL.createObjectURL(b);
        setSrc(url);
      })
      .catch((e) => !gone && setErr(e.message));
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  const [big, setBig] = useState(false);
  if (err) return <div className="alert alert-error">{err}</div>;
  if (!src) return <div className="spinner" />;
  return (
    <button type="button" className={`rx${big ? ' rx-big' : ''}`} onClick={() => setBig(!big)} aria-label={big ? 'Make the prescription smaller' : 'Make the prescription bigger'}>
      <img src={src} alt="Prescription" />
      <span className="tiny muted">{big ? 'Tap to make it smaller' : 'Tap to read it'}</span>
    </button>
  );
}

export function Bill({ o }) {
  if (!o.items) return null;
  return (
    <table className="med-bill">
      <tbody>
        {o.items.map((i, n) => <tr key={n}><td>{i.name} <span className="muted">× {i.qty}</span></td><td className="right">{inr(i.price)}</td></tr>)}
        <tr><td>Delivery</td><td className="right">{inr(o.delivery_fee)}</td></tr>
        <tr className="total"><td>Total</td><td className="right">{inr(o.total)}</td></tr>
      </tbody>
    </table>
  );
}

/** Time left until `at`, or how late it is. */
export function Countdown({ at, late = 'late' }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.round((new Date(at) - now) / 1000);
  const text = `${Math.floor(Math.abs(s) / 60)}:${String(Math.abs(s) % 60).padStart(2, '0')}`;
  return <b className={s < 0 ? 'text-red' : ''}>{s < 0 ? `${text} ${late}` : `${text} left`}</b>;
}

export const tookText = (o) => {
  const min = Math.max(1, Math.round((new Date(o.delivered_at) - new Date(o.confirmed_at)) / 60000));
  return `Delivered in ${min} min${new Date(o.delivered_at) > new Date(o.due_at) ? ' (late)' : ''}`;
};
