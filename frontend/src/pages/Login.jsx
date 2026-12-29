import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { post } from '../lib/api';
import { useAuth, homeFor } from '../lib/auth';
import { ServerNote } from './ServerSetup';

export default function Login() {
  const { signIn } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [form, setForm] = useState({ identifier: '', password: '' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const { token, user } = await post('/auth/login', form);
      signIn(token, user);
      const from = loc.state?.from;
      nav(from && from !== '/login' ? from : homeFor(user), { replace: true });
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <form className="card auth-card" onSubmit={submit}>
        <h1>Welcome back</h1>
        <p className="muted">Log in as a citizen, driver or admin.</p>
        {err && <div className="alert alert-error">{err}</div>}
        <label>Email or phone
          <input autoFocus required value={form.identifier} onChange={(e) => setForm({ ...form, identifier: e.target.value })} autoComplete="username" autoCapitalize="none" />
        </label>
        <label>
          <span className="label-row">Password <Link to="/forgot-password" className="small">Forgot password?</Link></span>
          <input type="password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="current-password" />
        </label>
        <button className="btn btn-dark btn-block" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
        <p className="muted small center">New here? <Link to="/register">Create an account</Link> · <Link to="/driver/register">Driver sign-up</Link></p>
        <ServerNote />
      </form>
    </div>
  );
}
