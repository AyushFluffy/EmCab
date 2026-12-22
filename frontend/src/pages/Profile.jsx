import { ServerNote } from './ServerSetup';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Avatar from '../components/Avatar';
import { StatusChip } from '../components/BookingBits';
import { SeverityChip } from '../components/CaseCard';
import { api, get, patch, post, setToken } from '../lib/api';
import { useAuth } from '../lib/auth';
import { dt, inr, isPet } from '../lib/format';
import { PetPhoto, petLine } from '../components/PetBits';
import Vehicle from '../components/Vehicle';
import { toSmallJpeg } from '../lib/photo';
import MedicalFields, { emptyMedical } from '../components/MedicalFields';
import { DevLink } from './ForgotPassword';


function Photo({ user, setUser }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const run = async (fn) => {
    setErr(null);
    setBusy(true);
    try {
      setUser((await fn()).user);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const choose = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) run(async () => api('/profile/avatar', { method: 'PUT', body: { image: await toSmallJpeg(file) } }));
  };
  return (
    <div className="photo">
      <Avatar url={user.avatar_url} name={user.full_name} size={96} />
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={choose} />
      <div className="photo-btns">
        <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => input.current.click()}>{busy ? 'Saving…' : user.avatar_url ? 'Change photo' : 'Add photo'}</button>
        {user.avatar_url && <button className="btn-link small" disabled={busy} onClick={() => run(() => api('/profile/avatar', { method: 'DELETE' }))}>Remove</button>}
      </div>
      {err && <div className="alert alert-error small">{err}</div>}
    </div>
  );
}

function Details({ user, setUser }) {
  const pick = (u) => ({ full_name: u.full_name, phone: u.phone, ...emptyMedical(u) });
  const [form, setForm] = useState(() => pick(user));
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const { user: u } = await patch('/profile', form);
      setUser(u);
      setForm(pick(u));
      setMsg({ ok: true, text: 'Saved' });
    } catch (e2) {
      setMsg({ ok: false, text: e2.message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="card" onSubmit={save}>
      <h2>Your details</h2>
      <div className="row2">
        <label>Full name<input value={form.full_name} onChange={set('full_name')} maxLength={120} required /></label>
        <label>Phone<input type="tel" value={form.phone} onChange={set('phone')} required /></label>
      </div>
      <label>Email<input value={user.email} disabled /></label>

      <MedicalFields form={form} set={(k, v) => setForm((f) => ({ ...f, [k]: v }))} />
      {msg && <div className={`alert ${msg.ok ? 'alert-ok' : 'alert-error'}`}>{msg.text}</div>}
      <button className="btn btn-dark" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
    </form>
  );
}

function Password() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [devUrl, setDevUrl] = useState(null);
  const [form, setForm] = useState({ current_password: '', new_password: '' });
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!open) return <button className="btn btn-ghost" onClick={() => setOpen(true)}>🔒 Change password</button>;
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const r = await post('/profile/password', form);
      setToken(r.token); // other devices are signed out; this one stays logged in
      setForm({ current_password: '', new_password: '' });
      setMsg({ ok: true, text: 'Password changed. Other devices have been logged out.' });
    } catch (e2) {
      setMsg({ ok: false, text: e2.message });
    } finally {
      setBusy(false);
    }
  };
  const forgot = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await post('/auth/forgot-password', { identifier: user.email });
      setMsg({ ok: true, text: `We’ve emailed a reset link to ${user.email}. It works for 30 minutes.` });
      setDevUrl(r.dev_reset_url || null);
    } catch (e2) {
      setMsg({ ok: false, text: e2.message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="card" onSubmit={save}>
      <h2>Change password</h2>
      <div className="row2">
        <label>Current password<input type="password" autoComplete="current-password" value={form.current_password} onChange={(e) => setForm({ ...form, current_password: e.target.value })} required /></label>
        <label>New password <span className="muted small">(min 8 characters)</span><input type="password" autoComplete="new-password" minLength={8} value={form.new_password} onChange={(e) => setForm({ ...form, new_password: e.target.value })} required /></label>
      </div>
      {msg && <div className={`alert ${msg.ok ? 'alert-ok' : 'alert-error'}`}>{msg.text}</div>}
      <DevLink url={devUrl} />
      <div className="btn-row">
        <button className="btn btn-dark" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={forgot}>Forgot current password?</button>
        <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>Close</button>
      </div>
    </form>
  );
}

function Rides({ rows, driver }) {
  if (!rows) return <div className="spinner" />;
  if (!rows.length) return <div className="empty">{driver ? 'No trips yet. Go online from the Drive tab.' : <>No rides yet. <Link to="/book">Book an ambulance</Link></>}</div>;
  return (
    <div className="list">
      {rows.slice(0, 5).map((b) => (
        <Link key={b.id} to={`/booking/${b.id}`} className="list-item">
          <span className="veh-slot"><Vehicle code={b.category_code} /></span>
          <div className="grow">
            <b>{driver ? b.citizen_name : b.category_name}</b> <span className="muted small">#{b.id}</span>
            <div className="muted small">{dt(b.created_at)}{!driver && b.driver_name ? ` · ${b.driver_name}` : ''}</div>
            {b.case_title && <div className="small case-line">{b.case_title} <SeverityChip severity={b.case_severity} /></div>}
          </div>
          <div className="right">
            <StatusChip status={b.status} onSite={b.category_code === 'FIRST_AID_BIKE'} pet={isPet(b.category_code)} />
            <div className="price">{inr(b.final_fare ?? b.estimated_fare)}</div>
          </div>
        </Link>
      ))}
    </div>
  );
}

/** Saved pets, with a link to add or edit them. */
function PetsSummary() {
  const [pets, setPets] = useState(null);
  useEffect(() => { get('/pets').then((d) => setPets(d.pets)).catch(() => {}); }, []);
  if (!pets) return null;
  return (
    <>
      <div className="section-head">
        <h2>My pets</h2>
        <Link to="/pets" className="small">{pets.length ? 'Add or edit' : 'Add a pet'}</Link>
      </div>
      {pets.length > 0 ? (
        <div className="list">
          {pets.map((p) => (
            <Link key={p.id} to="/pets" className="list-item">
              <PetPhoto pet={p} />
              <div className="grow"><b>{p.name}</b><div className="muted small">{petLine(p)}</div></div>
            </Link>
          ))}
        </div>
      ) : <div className="empty">Save your dog or cat to book vet rides faster. <Link to="/pets">Add a pet</Link></div>}
    </>
  );
}

export default function Profile() {
  const { user, setUser, signOut } = useAuth();
  const nav = useNavigate();
  const [data, setData] = useState(null);
  const [rides, setRides] = useState(null);
  const [recent, setRecent] = useState(null);
  const [err, setErr] = useState(null);
  const isDriver = user.active_role === 'driver';

  useEffect(() => {
    get('/profile').then(setData).catch((e) => setErr(e.message));
    (isDriver ? get('/drivers/me/trips').then((d) => d.trips) : get('/bookings').then((d) => d.bookings))
      .then(setRides).catch((e) => setErr(e.message));
    if (user.is_admin) {
      Promise.all([get('/admin/stats'), get('/admin/bookings')])
        .then(([s, b]) => setRecent({ stats: s, bookings: b.bookings.slice(0, 5) }))
        .catch((e) => setErr(e.message));
    }
  }, [isDriver, user.is_admin]);

  const r = data?.rides;
  const t = data?.trips;
  return (
    <div className="page">
      <div className="card profile-head">
        <Photo user={user} setUser={setUser} />
        <div className="grow">
          <h1>{user.full_name}</h1>
          <div className="muted small">{user.email} · {user.phone}</div>
          <div className="btn-row">
            {user.is_admin && <span className="chip chip-admin">Admin</span>}
            {user.driver && <span className="chip">{user.driver.category_name} driver</span>}
            <span className="chip">{isDriver ? 'Driver mode' : 'Citizen mode'}</span>
            {user.blood_group && <span className="chip chip-cancelled">🩸 {user.blood_group}</span>}
            {user.blood_donor && <Link to="/donate" className="chip chip-donor">❤️ Blood donor · see requests</Link>}
          </div>
          <div className="muted tiny">Member since {dt(user.created_at)}</div>
        </div>
      </div>

      {err && <div className="alert alert-error">{err}</div>}

      {isDriver && t && (
        <div className="stats">
          <div className="stat"><span>Trips completed</span><b>{t.completed}</b></div>
          <div className="stat"><span>Earned this week</span><b>{inr(t.earnings_week)}</b></div>
          <div className="stat"><span>Total earned</span><b>{inr(t.earnings)}</b></div>
          <div className="stat"><span>SOS calls handled</span><b>{t.sos}</b></div>
          <div className="stat"><span>Distance driven</span><b>{t.km.toFixed(1)} km</b></div>
        </div>
      )}
      {!isDriver && r && (
        <div className="stats">
          <div className="stat"><span>Rides booked</span><b>{r.total}</b></div>
          <div className="stat"><span>Completed</span><b>{r.completed}</b></div>
          <div className="stat"><span>Total spent</span><b>{inr(r.spent)}</b></div>
          <div className="stat"><span>SOS used</span><b>{r.sos}</b></div>
        </div>
      )}

      {isDriver && user.driver && (
        <div className="card kv-card">
          <h2>Your vehicle</h2>
          <div className="kv">
            <div><span>Service</span><b>{user.driver.category_name}</b></div>
            <div><span>Vehicle number</span><b>{user.driver.vehicle_number}</b></div>
            <div><span>Licence number</span><b>{user.driver.license_number}</b></div>
            <div><span>Status</span><b>{user.driver.is_online ? '🟢 Online' : '⚪ Offline'}</b></div>
          </div>
        </div>
      )}

      <div className="section-head">
        <h2>{isDriver ? 'Past trips' : 'Past rides'}</h2>
        <Link to={isDriver ? '/driver/trips' : '/history'} className="small">See all</Link>
      </div>
      <Rides rows={rides} driver={isDriver} />

      {!isDriver && <PetsSummary />}

      {user.is_admin && recent && (
        <>
          <div className="section-head">
            <h2>Across EmCab</h2>
            <Link to="/admin" className="small">Open admin</Link>
          </div>
          <div className="stats">
            <div className="stat"><span>Bookings today</span><b>{recent.stats.bookings_today}</b></div>
            <div className="stat"><span>Drivers online</span><b>{recent.stats.drivers_online} / {recent.stats.drivers_total}</b></div>
            <div className="stat"><span>Users</span><b>{recent.stats.users}</b></div>
            <div className="stat"><span>Revenue</span><b>{inr(recent.stats.revenue)}</b></div>
          </div>
          <div className="list">
            {recent.bookings.map((b) => (
              <Link key={b.id} to={`/booking/${b.id}`} className="list-item">
                <div className="grow">
                  <b>{b.category_name}</b> <span className="muted small">#{b.id}</span>
                  <div className="muted small">{dt(b.created_at)} · {b.citizen_name}{b.driver_name ? ` → ${b.driver_name}` : ''}</div>
                </div>
                <div className="right"><StatusChip status={b.status} /><div className="price">{inr(b.final_fare ?? b.estimated_fare)}</div></div>
              </Link>
            ))}
          </div>
        </>
      )}

      <div className="profile-forms">
        <Details user={user} setUser={setUser} />
        <Password />
        <button className="btn btn-outline-red" onClick={() => { signOut(); nav('/'); }}>Log out</button>
      </div>
      <ServerNote />
    </div>
  );
}
