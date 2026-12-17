import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, post } from '../lib/api';
import MedicalFields, { emptyMedical } from '../components/MedicalFields';
import { toSmallJpeg } from '../lib/photo';
import Avatar from '../components/Avatar';
import { useAuth } from '../lib/auth';

/** Optional profile photo on sign-up; it is uploaded right after the account is created. */
export function PhotoPicker({ photo, setPhoto, name }) {
  const [err, setErr] = useState(null);
  const choose = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      setErr(null);
      setPhoto(await toSmallJpeg(f));
    } catch (e2) {
      setErr(e2.message);
    }
  };
  return (
    <div className="signup-photo">
      {photo ? <div className="avatar" style={{ width: 64, height: 64 }}><img src={photo} alt="" /></div> : <Avatar name={name || '?'} size={64} />}
      <label className="btn btn-sm btn-ghost">{photo ? 'Change photo' : 'Add a profile photo (optional)'}<input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={choose} /></label>
      {photo && <button type="button" className="btn-link small" onClick={() => setPhoto(null)}>Remove</button>}
      {err && <div className="alert alert-error small">{err}</div>}
    </div>
  );
}

/** Upload the chosen sign-up photo; the account works even if this fails. */
export async function uploadSignupPhoto(photo) {
  if (!photo) return null;
  try {
    return (await api('/profile/avatar', { method: 'PUT', body: { image: photo } })).user;
  } catch {
    return null;
  }
}

export const UserFields = ({ form, set }) => (
  <>
    <label>Full name
      <input required value={form.full_name} onChange={(e) => set('full_name', e.target.value)} autoComplete="name" />
    </label>
    <div className="row2">
      <label>Email
        <input type="email" required value={form.email} onChange={(e) => set('email', e.target.value)} autoComplete="email" />
      </label>
      <label>Phone
        <input type="tel" required value={form.phone} onChange={(e) => set('phone', e.target.value)} autoComplete="tel" placeholder="9876543210" />
      </label>
    </div>
    <label>Password <span className="muted small">(min 8 characters)</span>
      <input type="password" required minLength={8} value={form.password} onChange={(e) => set('password', e.target.value)} autoComplete="new-password" />
    </label>
  </>
);

export default function Register() {
  const { signIn } = useAuth();
  const nav = useNavigate();
  const [form, setForm] = useState({ full_name: '', email: '', phone: '', password: '', ...emptyMedical() });
  const [photo, setPhoto] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const { token, user } = await post('/auth/register', form);
      signIn(token, user);
      signIn(token, (await uploadSignupPhoto(photo)) || user);
      nav('/book', { replace: true });
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <form className="card auth-card" onSubmit={submit}>
        <h1>Create your account</h1>
        <p className="muted">Book emergency transport for yourself or someone else.</p>
        {err && <div className="alert alert-error">{err}</div>}
        <PhotoPicker photo={photo} setPhoto={setPhoto} name={form.full_name} />
        <UserFields form={form} set={set} />
        <MedicalFields form={form} set={set} />
        <button className="btn btn-red btn-block" disabled={busy}>{busy ? 'Creating…' : 'Sign up'}</button>
        <p className="muted small center">Already registered? <Link to="/login">Log in</Link></p>
      </form>
    </div>
  );
}
