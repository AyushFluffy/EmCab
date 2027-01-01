import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { get, post, put } from '../lib/api';
import { StatusChip } from '../components/BookingBits';
import AdminPharmacies from '../components/AdminPharmacies';
import { useSocketEvent } from '../lib/socket';
import { ago, dt, inr, STATUS_LABEL } from '../lib/format';

const TABS = ['Bookings', 'Payments', 'Payouts', 'Drivers', 'Pharmacies', 'Blood', 'Pricing', 'Users'];

export default function Admin() {
  const [tab, setTab] = useState('Bookings');
  const [stats, setStats] = useState(null);
  const [err, setErr] = useState(null);

  const loadStats = useCallback(() => get('/admin/stats').then(setStats).catch((e) => setErr(e.message)), []);
  useEffect(() => {
    loadStats();
    const t = setInterval(loadStats, 15000);
    return () => clearInterval(t);
  }, [loadStats]);

  const active = stats ? ['searching', 'accepted', 'arrived', 'picked_up'].reduce((n, s) => n + (stats.bookings_by_status[s] || 0), 0) : 0;

  return (
    <div className="page wide">
      <h1>Operations dashboard</h1>
      {err && <div className="alert alert-error">{err}</div>}
      {stats && (
        <div className="stats">
          <div className="stat"><span>Active bookings</span><b>{active}</b></div>
          <div className="stat"><span>Bookings today</span><b>{stats.bookings_today}</b></div>
          <div className="stat"><span>Drivers online</span><b>{stats.drivers_online} / {stats.drivers_total}</b></div>
          <div className="stat"><span>Completed</span><b>{stats.bookings_by_status.completed || 0}</b></div>
          <div className="stat"><span>Revenue</span><b>{inr(stats.revenue)}</b></div>
          <div className="stat"><span>Users</span><b>{stats.users}</b></div>
          <div className={`stat${stats.open_blood_requests ? ' stat-blood' : ''}`}><span>Open blood requests</span><b>{stats.open_blood_requests}</b></div>
        </div>
      )}
      <div className="tabs">
        {TABS.map((t) => (
          <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>
      {tab === 'Bookings' && <Bookings />}
      {tab === 'Payments' && <Payments />}
      {tab === 'Payouts' && <Payouts />}
      {tab === 'Drivers' && <Drivers />}
      {tab === 'Pharmacies' && <AdminPharmacies />}
      {tab === 'Blood' && <Blood />}
      {tab === 'Pricing' && <Pricing />}
      {tab === 'Users' && <Users />}
    </div>
  );
}

function useList(path, key) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState(null);
  const load = useCallback(() => get(path).then((d) => setRows(d[key])).catch((e) => setErr(e.message)), [path, key]);
  useEffect(() => {
    load();
  }, [load]);
  return { rows, err, load };
}

function Bookings() {
  const [status, setStatus] = useState('');
  const { rows, err, load } = useList(`/admin/bookings${status ? `?status=${status}` : ''}`, 'bookings');
  useEffect(() => {
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [load]);
  return (
    <div>
      <div className="toolbar">
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button className="btn btn-ghost btn-sm" onClick={load}>Refresh</button>
      </div>
      {err && <div className="alert alert-error">{err}</div>}
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>#</th><th>Created</th><th>Citizen</th><th>Service</th><th>Driver</th><th>Status</th><th>Fare</th></tr></thead>
          <tbody>
            {rows?.map((b) => (
              <tr key={b.id}>
                <td><Link to={`/booking/${b.id}`}>{b.id}</Link></td>
                <td>{dt(b.created_at)}</td>
                <td>{b.citizen_name}<div className="muted tiny">{b.citizen_phone}</div></td>
                <td>{b.category_name}</td>
                <td>{b.driver_name || '—'}</td>
                <td><StatusChip status={b.status} /></td>
                <td>{inr(b.final_fare ?? b.estimated_fare)}{Number(b.change_fee) > 0 && <div className="muted tiny">incl. change fee</div>}</td>
              </tr>
            ))}
            {rows?.length === 0 && <tr><td colSpan={7} className="muted center">No bookings</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const PAY_CHIP = { paid: ['chip-completed', 'Paid'], verifying: ['chip-searching', 'Check UPI'], failed: ['chip-cancelled', 'Failed'], rejected: ['chip-cancelled', 'Rejected'] };

/** All payment attempts; UPI payments wait here until someone matches the reference with the account. */
function Payments() {
  const { rows, err, load } = useList('/admin/payments', 'payments');
  const [busy, setBusy] = useState(null);
  const [actErr, setActErr] = useState(null);
  const verify = async (id, approve) => {
    setBusy(id);
    setActErr(null);
    try {
      await post(`/admin/payments/${id}/verify`, { approve });
      await load();
    } catch (e) {
      setActErr(e.message);
    } finally {
      setBusy(null);
    }
  };
  const waiting = rows?.filter((p) => p.status === 'verifying').length || 0;
  return (
    <div>
      <div className="toolbar">
        <span className="small">{waiting ? <b>{waiting} UPI payment{waiting > 1 ? 's' : ''} to check</b> : 'No UPI payments waiting'}. Match each reference (UTR) with your UPI account before approving.</span>
        <button className="btn btn-ghost btn-sm" onClick={load}>Refresh</button>
      </div>
      {(err || actErr) && <div className="alert alert-error">{err || actErr}</div>}
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>#</th><th>Date</th><th>Citizen</th><th>Trip</th><th>Method</th><th>Reference</th><th>Amount</th><th>Status</th></tr></thead>
          <tbody>
            {rows?.map((p) => (
              <tr key={p.id}>
                <td>{p.id}</td>
                <td>{dt(p.created_at)}</td>
                <td>{p.citizen_name}<div className="muted tiny">{p.citizen_phone}</div></td>
                <td><Link to={`/booking/${p.booking_id}`}>#{p.booking_id}</Link><div className="muted tiny">{p.category_name}</div></td>
                <td>{p.method === 'card' ? `Card •••• ${p.card_last4}` : p.method === 'upi' ? 'UPI' : p.bank}{p.is_test ? <div className="muted tiny">test</div> : null}</td>
                <td className="mono small">{p.reference}</td>
                <td>{inr(p.amount)}</td>
                <td>
                  <span className={`chip ${PAY_CHIP[p.status][0]}`}>{PAY_CHIP[p.status][1]}</span>
                  {p.status === 'verifying' && (
                    <div className="btn-row">
                      <button className="btn btn-sm btn-dark" disabled={busy === p.id} onClick={() => verify(p.id, true)}>Received</button>
                      <button className="btn btn-sm btn-ghost" disabled={busy === p.id} onClick={() => verify(p.id, false)}>Not found</button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {rows?.length === 0 && <tr><td colSpan={8} className="muted center">No payments yet</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const METHOD_LABEL = { upi: 'UPI', bank: 'Bank transfer', cash: 'Cash' };

/** Drivers get their share of completed trips; the admin sends it and records the reference here. */
function Payouts() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [sending, setSending] = useState(null); // driver id
  const [showSim, setShowSim] = useState(false);
  const load = useCallback(() => get('/admin/payouts').then(setData).catch((e) => setErr(e.message)), []);
  useEffect(() => {
    load();
  }, [load]);
  if (!data) return err ? <div className="alert alert-error">{err}</div> : <div className="spinner" />;
  const sharePct = Number(data.share_pct);
  const drivers = data.drivers.filter((d) => showSim || !d.is_simulated);
  const simCount = data.drivers.filter((d) => d.is_simulated).length;
  return (
    <div>
      <p className="small">Drivers keep <b>{sharePct}%</b> of each completed trip’s fare and EmCab keeps <b>{100 - sharePct}%</b>. Send the money by UPI or bank transfer, then record it here with the reference number.</p>
      <div className="stats">
        <div className="stat"><span>All completed fares</span><b>{inr(data.totals.gross)}</b></div>
        <div className="stat"><span>Due to drivers</span><b>{inr(data.totals.due)}</b></div>
        <div className="stat"><span>Paid to drivers</span><b>{inr(data.totals.paid)}</b></div>
        <div className="stat"><span>EmCab’s {100 - sharePct}%</span><b>{inr(data.totals.commission)}</b></div>
      </div>
      {err && <div className="alert alert-error">{err}</div>}
      {sending && <SendPayout driverId={sending} onClose={() => setSending(null)} onSent={() => { setSending(null); load(); }} />}
      <div className="toolbar">
        <b>Drivers</b>
        <span className="grow" />
        {simCount > 0 && (
          <label className="check small" style={{ margin: 0 }}>
            <input type="checkbox" checked={showSim} onChange={(e) => setShowSim(e.target.checked)} /> Show {simCount} simulated drivers
          </label>
        )}
        <button className="btn btn-ghost btn-sm" onClick={load}>Refresh</button>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Driver</th><th>Unpaid trips</th><th>Their fares</th><th>EmCab {100 - sharePct}%</th><th>Due ({sharePct}%)</th><th>Paid so far</th><th>Pay to</th><th /></tr></thead>
          <tbody>
            {drivers.map((d) => (
              <tr key={d.id}>
                <td>{d.full_name}{d.is_simulated && <span className="chip" style={{ marginLeft: 6 }}>simulated</span>}<div className="muted tiny">{d.category_name} · {d.vehicle_number}</div></td>
                <td>{d.due_trips}<div className="muted tiny">of {d.total_trips} completed</div></td>
                <td>{inr(d.due_gross)}</td>
                <td>{inr(d.due_commission)}</td>
                <td><b>{inr(d.due)}</b></td>
                <td>{inr(d.paid)}{d.last_paid_at && <div className="muted tiny">last {dt(d.last_paid_at)}</div>}</td>
                <td className="small">
                  {d.payout_upi && <div>UPI {d.payout_upi}</div>}
                  {d.bank && <div className="pay-to-bank">🏦 {d.bank.bank_name || 'Bank'} •••• {d.bank.last4}<div className="muted tiny">{d.bank.ifsc} · updated {dt(d.bank.updated_at)}</div></div>}
                  {!d.payout_upi && !d.bank && <span className="muted">No payout details yet</span>}
                  <div className="muted tiny">{d.phone}</div>
                </td>
                <td>{d.due > 0
                  ? <button className="btn btn-sm btn-dark" onClick={() => setSending(d.id)}>Send {inr(d.due)}</button>
                  : d.total_trips > 0 ? <span className="chip chip-completed">All paid</span> : <span className="chip">No trips yet</span>}</td>
              </tr>
            ))}
            {drivers.length === 0 && <tr><td colSpan={8} className="muted center">No drivers yet</td></tr>}
          </tbody>
        </table>
      </div>
      <h3>Payout history</h3>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>#</th><th>Date</th><th>Driver</th><th>Trips</th><th>Fares</th><th>EmCab</th><th>Sent</th><th>Method</th><th>Reference</th></tr></thead>
          <tbody>
            {data.payouts.map((p) => (
              <tr key={p.id}>
                <td>{p.id}</td>
                <td>{dt(p.created_at)}<div className="muted tiny">by {p.paid_by_name}</div></td>
                <td>{p.driver_name}</td>
                <td>{p.trips}</td>
                <td>{inr(p.gross)}</td>
                <td>{inr(p.commission)}</td>
                <td><b>{inr(p.amount)}</b><div className="muted tiny">{Number(p.share_pct)}%</div></td>
                <td>{METHOD_LABEL[p.method]}{p.paid_to && <div className="muted tiny">{p.paid_to}</div>}</td>
                <td className="mono small">{p.reference || '—'}{p.note && <div className="muted tiny">{p.note}</div>}</td>
              </tr>
            ))}
            {data.payouts.length === 0 && <tr><td colSpan={9} className="muted center">No payouts sent yet</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SendPayout({ driverId, onClose, onSent }) {
  const [info, setInfo] = useState(null);
  const [form, setForm] = useState({ method: 'upi', reference: '', note: '' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    get(`/admin/payouts/drivers/${driverId}`).then((d) => {
      setInfo(d);
      if (!d.driver.payout_upi) setForm((f) => ({ ...f, method: d.driver.bank ? 'bank' : 'cash' }));
    }).catch((e) => setErr(e.message));
  }, [driverId]);
  if (!info) return <div className="card">{err ? <div className="alert alert-error">{err}</div> : <div className="spinner" />}</div>;
  const d = info.driver;
  const upiLink = d.payout_upi
    ? `upi://pay?pa=${encodeURIComponent(d.payout_upi)}&pn=${encodeURIComponent(d.full_name)}&am=${info.amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent('EmCab payout')}`
    : null;
  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      await post('/admin/payouts', { driver_id: d.id, expected_amount: info.amount, ...form });
      onSent();
    } catch (e2) {
      setErr(e2.message);
      setBusy(false);
    }
  };
  return (
    <form className="card payout-card" onSubmit={submit}>
      <div className="sheet-head">
        <h2>Send {inr(info.amount)} to {d.full_name}</h2>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>Close</button>
      </div>
      <p className="small muted">{info.trips.length} unpaid trip{info.trips.length > 1 ? 's' : ''}: fares {inr(info.gross)} − EmCab {100 - Number(info.share_pct)}% {inr(info.commission)} = <b>{inr(info.amount)}</b> for the driver.</p>
      <div className="table-wrap payout-trips">
        <table className="table">
          <thead><tr><th>Trip</th><th>Completed</th><th>Fare</th><th>EmCab</th><th>Driver</th></tr></thead>
          <tbody>
            {info.trips.map((t) => (
              <tr key={t.id}>
                <td><Link to={`/booking/${t.id}`}>#{t.id}</Link><div className="muted tiny">{t.category_name}</div></td>
                <td>{dt(t.completed_at)}</td>
                <td>{inr(t.gross)}</td>
                <td>{inr(t.commission)}</td>
                <td>{inr(t.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ol className="small payout-steps">
        <li>
          Send <b>{inr(info.amount)}</b> to the driver
          {!d.payout_upi && !d.bank && <>. They haven’t added a UPI ID or bank account yet, so call them on {d.phone}</>}:
          {d.payout_upi && (
            <div className="copy-row">
              <span>UPI ID <b className="mono">{d.payout_upi}</b></span>
              {upiLink && <span><a className="btn btn-sm btn-ghost" href={upiLink}>Open UPI app</a> <span className="muted tiny">(on a phone)</span></span>}
            </div>
          )}
          {d.bank && (d.bank.unreadable ? (
            <div className="alert alert-error">The saved bank account can’t be read (the server’s key changed). Ask the driver to add it again.</div>
          ) : (
            <div className="copy-row bank-details">
              <span>Name <b>{d.bank.holder}</b></span>
              <span>Account <b className="mono">{d.bank.account_number}</b> <CopyBtn text={d.bank.account_number} /></span>
              <span>IFSC <b className="mono">{d.bank.ifsc}</b> <CopyBtn text={d.bank.ifsc} /></span>
              {d.bank.bank_name && <span>Bank <b>{d.bank.bank_name}</b></span>}
              <span className="muted tiny">updated {dt(d.bank.updated_at)}</span>
            </div>
          ))}
        </li>
        <li>Then record it below. This only records the payment; EmCab doesn’t move the money itself.</li>
      </ol>
      <div className="row2">
        <label>Paid by
          <select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
            <option value="upi">UPI</option>
            <option value="bank">Bank transfer</option>
            <option value="cash">Cash</option>
          </select>
        </label>
        <label>{form.method === 'cash' ? 'Reference (optional)' : form.method === 'upi' ? 'UPI reference (UTR)' : 'Bank transaction id'}
          <input value={form.reference} required={form.method !== 'cash'} minLength={form.method === 'cash' ? undefined : 4} maxLength={60}
            onChange={(e) => setForm({ ...form, reference: e.target.value })} />
        </label>
      </div>
      <label>Note (optional)<input maxLength={255} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="e.g. December week 2" /></label>
      {err && <div className="alert alert-error">{err}</div>}
      <button className="btn btn-dark" disabled={busy}>{busy ? 'Saving…' : `Mark ${inr(info.amount)} as paid`}</button>
    </form>
  );
}

function CopyBtn({ text }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="link-btn tiny" onClick={() => navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); })}>
      {done ? 'Copied' : 'Copy'}
    </button>
  );
}

function Drivers() {
  const { rows, err, load } = useList('/admin/drivers', 'drivers');
  useEffect(() => {
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [load]);
  return (
    <div className="table-wrap">
      {err && <div className="alert alert-error">{err}</div>}
      <table className="table">
        <thead><tr><th>Driver</th><th>Service</th><th>Vehicle</th><th>Status</th><th>Last GPS</th><th>Trips</th></tr></thead>
        <tbody>
          {rows?.map((d) => (
            <tr key={d.id}>
              <td>{d.full_name}<div className="muted tiny">{d.phone}</div></td>
              <td>{d.category_name}</td>
              <td>{d.vehicle_number}<div className="muted tiny">DL {d.license_number}</div></td>
              <td>
                {d.active_booking_id ? <Link to={`/booking/${d.active_booking_id}`} className="chip chip-picked_up">On trip #{d.active_booking_id}</Link>
                  : d.is_online ? <span className="chip chip-completed">Online</span> : <span className="chip">Offline</span>}
              </td>
              <td>{d.current_lat != null ? <>{Number(d.current_lat).toFixed(4)}, {Number(d.current_lng).toFixed(4)}<div className="muted tiny">{ago(d.location_updated_at)}</div></> : '—'}</td>
              <td>{d.completed_trips}</td>
            </tr>
          ))}
          {rows?.length === 0 && <tr><td colSpan={6} className="muted center">No drivers yet — drivers sign up at /driver/register.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

const PRICE_FIELDS = [
  ['base_fare', 'Base ₹'], ['per_km', '₹ / km'], ['per_min', '₹ / min'], ['min_fare', 'Min ₹'], ['max_fare', 'Max ₹'], ['avg_speed_kmh', 'Speed km/h'],
];

function Pricing() {
  const [cats, setCats] = useState(null);
  const [msg, setMsg] = useState(null);
  useEffect(() => {
    get('/categories').then((d) => setCats(d.categories)).catch((e) => setMsg({ type: 'error', text: e.message }));
  }, []);
  const set = (id, k, v) => setCats((cs) => cs.map((c) => (c.id === id ? { ...c, [k]: v } : c)));
  const save = async (c) => {
    setMsg(null);
    try {
      await put(`/admin/categories/${c.id}`, Object.fromEntries(PRICE_FIELDS.map(([k]) => [k, c[k]])));
      setMsg({ type: 'ok', text: `${c.name} pricing saved.` });
    } catch (e) {
      setMsg({ type: 'error', text: e.message });
    }
  };
  return (
    <div>
      <p className="muted small">Fare = (base + per-km × distance + per-min × duration) × night multiplier, clamped between min and max.</p>
      {msg && <div className={`alert alert-${msg.type}`}>{msg.text}</div>}
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Service</th>{PRICE_FIELDS.map(([, l]) => <th key={l}>{l}</th>)}<th /></tr></thead>
          <tbody>
            {cats?.map((c) => (
              <tr key={c.id}>
                <td><b>{c.name}</b></td>
                {PRICE_FIELDS.map(([k]) => (
                  <td key={k}><input className="num" type="number" min={0} step="any" value={c[k]} onChange={(e) => set(c.id, k, e.target.value)} /></td>
                ))}
                <td><button className="btn btn-dark btn-sm" onClick={() => save(c)}>Save</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const day = (s) => (s ? new Date(`${s}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

/** Blood donors: supply per group, every request and its outcome, and the donor register. */
function Blood() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(null);
  const [filter, setFilter] = useState('');
  const load = useCallback(() => get('/admin/blood').then(setData).catch((e) => setErr(e.message)), []);
  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);
  useSocketEvent('blood:response', load);

  const act = async (id, path, done) => {
    setBusy(id);
    setMsg(null);
    try {
      const res = await post(`/blood/requests/${id}/${path}`);
      setMsg({ type: 'ok', text: done(res) });
      await load();
    } catch (e) {
      setMsg({ type: 'error', text: e.message });
    } finally {
      setBusy(null);
    }
  };

  if (err) return <div className="alert alert-error">{err}</div>;
  if (!data) return <div className="spinner" />;
  const donors = filter ? data.donors.filter((d) => d.blood_group === filter) : data.donors;
  return (
    <div>
      <div className="stats">
        <div className="stat"><span>Registered donors</span><b>{data.totals.donors}</b></div>
        <div className="stat"><span>Donations recorded</span><b>{data.totals.donations}</b></div>
        <div className="stat"><span>Requests fulfilled</span><b>{data.totals.fulfilled}</b></div>
        <div className={`stat${data.totals.open_requests ? ' stat-blood' : ''}`}><span>Open requests</span><b>{data.totals.open_requests}</b></div>
      </div>

      <h3>Donors available by blood group</h3>
      <p className="muted small">Available = signed up as a donor, rested {data.gap_days} days since their last donation, and not driving a trip. Groups with fewer than 3 available donors are marked low.</p>
      <div className="blood-groups">
        {data.groups.map((g) => (
          <button key={g.blood_group} className={`blood-group${g.available < 3 ? ' low' : ''}${filter === g.blood_group ? ' on' : ''}`}
            onClick={() => setFilter(filter === g.blood_group ? '' : g.blood_group)} title="Show these donors below">
            <b>{g.blood_group}</b>
            <span>{g.available} available</span>
            <span className="tiny">{g.donors} registered{g.available < 3 ? ' · low' : ''}</span>
          </button>
        ))}
      </div>

      <h3>Requests</h3>
      {msg && <div className={`alert alert-${msg.type}`}>{msg.text}</div>}
      {data.requests.length === 0 ? <div className="empty">No blood requests yet.</div> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>#</th><th>Group</th><th>Trip</th><th>Hospital</th><th>Asked by</th><th>Alerted</th><th>Answers</th><th>Donated</th><th>Status</th><th /></tr></thead>
            <tbody>
              {data.requests.map((r) => (
                <tr key={r.id}>
                  <td>{r.id}</td>
                  <td><span className="chip chip-cancelled">{r.blood_group}</span></td>
                  <td><Link to={`/booking/${r.booking_id}`}>#{r.booking_id}</Link><div className="muted tiny">{r.patient_name}</div></td>
                  <td>{r.hospital || '—'}</td>
                  <td>{r.requested_by_name}<div className="muted tiny">{ago(r.created_at)}</div></td>
                  <td>{r.donors_alerted}<div className="muted tiny">{r.alerted_at ? ago(r.alerted_at) : ''}</div></td>
                  <td>{r.offered}</td>
                  <td><b>{r.donated}</b> / {r.units_needed}</td>
                  <td>
                    {r.status === 'open' ? <span className="chip chip-searching">Open</span>
                      : r.donated >= r.units_needed ? <span className="chip chip-completed">Fulfilled</span>
                        : <span className="chip">Closed</span>}
                    {r.closed_at && <div className="muted tiny">{dt(r.closed_at)}</div>}
                  </td>
                  <td>
                    {r.status === 'open' && (
                      <div className="btn-row">
                        <button className="btn btn-sm btn-outline-red" disabled={busy === r.id}
                          onClick={() => act(r.id, 'realert', (x) => (x.donors_alerted ? `Request #${r.id}: ${x.donors_alerted} more donors alerted.` : `Request #${r.id}: every available donor was already alerted.`))}>Alert again</button>
                        <button className="btn btn-sm btn-ghost" disabled={busy === r.id} onClick={() => act(r.id, 'close', () => `Request #${r.id} closed.`)}>Close</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3>Donor register{filter ? ` · ${filter}` : ''} {filter && <button className="btn-link small" onClick={() => setFilter('')}>show all</button>}</h3>
      {donors.length === 0 ? <div className="empty">No donors{filter ? ` with ${filter}` : ''} yet.</div> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Name</th><th>Group</th><th>Phone</th><th>Donations</th><th>Last given</th><th>Status</th></tr></thead>
            <tbody>
              {donors.map((d) => (
                <tr key={d.id}>
                  <td>{d.full_name}</td>
                  <td><span className="chip chip-cancelled">{d.blood_group}</span></td>
                  <td>{d.phone}</td>
                  <td>{d.donations_count}</td>
                  <td>{day(d.last_donated_at)}</td>
                  <td>{d.rested ? <span className="chip chip-completed">Can donate</span> : <span className="chip">Resting</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Users() {
  const { rows, err } = useList('/admin/users', 'users');
  return (
    <div className="table-wrap">
      {err && <div className="alert alert-error">{err}</div>}
      <table className="table">
        <thead><tr><th>#</th><th>Name</th><th>Email</th><th>Phone</th><th>Roles</th><th>Joined</th></tr></thead>
        <tbody>
          {rows?.map((u) => (
            <tr key={u.id}>
              <td>{u.id}</td>
              <td>{u.full_name}</td>
              <td>{u.email}</td>
              <td>{u.phone}</td>
              <td>{[u.is_admin && 'Admin', 'Citizen', u.driver_id && 'Driver'].filter(Boolean).join(', ')}<div className="muted tiny">mode: {u.active_role}</div></td>
              <td>{dt(u.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
