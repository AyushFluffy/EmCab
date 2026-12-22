import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { get, post } from '../lib/api';
import { useAuth } from '../lib/auth';
import Vehicle from '../components/Vehicle';
import { PhotoPicker, UserFields, uploadSignupPhoto } from './Register';
import MedicalFields, { emptyMedical } from '../components/MedicalFields';

/**
 * Logged out: create a new driver account.
 * Logged in (citizen): add a driver profile to this account (then switch modes in the top bar).
 */
export default function DriverRegister() {
  const { user, signIn, setUser } = useAuth();
  const nav = useNavigate();
  const [cats, setCats] = useState([]);
  const [form, setForm] = useState({ full_name: '', email: '', phone: '', password: '', category_id: '', vehicle_number: '', license_number: '', ...emptyMedical() });
  const [photo, setPhoto] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    get('/categories').then((d) => setCats(d.categories)).catch((e) => setErr(e.message));
  }, []);

  if (user?.driver) {
    return (
      <div className="auth-page">
        <div className="card auth-card">
          <h1>You're already a driver</h1>
          <p className="muted">Use the Citizen / Driver switch in the top bar to change mode.</p>
          <Link className="btn btn-dark btn-block" to="/driver">Go to driver dashboard</Link>
        </div>
      </div>
    );
  }

  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      if (user) {
        const { user: u } = await post('/auth/become-driver', {
          category_id: form.category_id, vehicle_number: form.vehicle_number, license_number: form.license_number,
        });
        setUser(u);
      } else {
        const { token, user: u } = await post('/auth/register-driver', form);
        signIn(token, u);
        signIn(token, (await uploadSignupPhoto(photo)) || u);
      }
      nav('/driver', { replace: true });
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <form className="card auth-card" onSubmit={submit}>
        <h1>{user ? 'Become an EmCab driver' : 'Driver sign-up'}</h1>
        <p className="muted">
          Register your vehicle to start receiving emergency requests near you.
          {user && ' Your citizen account stays — you can switch between modes any time.'}
        </p>
        {err && <div className="alert alert-error">{err}</div>}
        {!user && <PhotoPicker photo={photo} setPhoto={setPhoto} name={form.full_name} />}
        {!user && <UserFields form={form} set={set} />}
        <label>What do you drive?</label>
        <div className="service-list">
          {cats.map((c) => (
            <button type="button" key={c.id} className={`service-row ${form.category_id === c.id ? 'on' : ''}`} onClick={() => set('category_id', c.id)}>
              <span className="veh-slot"><Vehicle code={c.code} driving={form.category_id === c.id} alert={form.category_id === c.id} /></span>
              <span className="grow"><b>{c.name}</b><span className="muted tiny block">{c.description}</span></span>
            </button>
          ))}
        </div>
        <div className="row2">
          <label>Vehicle number
            <input required value={form.vehicle_number} onChange={(e) => set('vehicle_number', e.target.value)} placeholder="KA01AB1234" />
          </label>
          <label>Driving licence no.
            <input required value={form.license_number} onChange={(e) => set('license_number', e.target.value)} />
          </label>
        </div>
        {!user && <MedicalFields form={form} set={set} />}
        <button className="btn btn-dark btn-block" disabled={busy || !form.category_id}>
          {busy ? 'Saving…' : !form.category_id ? 'Choose your vehicle type' : user ? 'Become a driver' : 'Create driver account'}
        </button>
        {!user && <p className="muted small center">Already have an EmCab account? <Link to="/login">Log in</Link>, then click "Become a driver".</p>}
      </form>
    </div>
  );
}
