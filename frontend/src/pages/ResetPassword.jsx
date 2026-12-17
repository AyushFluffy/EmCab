import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { post } from '../lib/api';
import { useAuth } from '../lib/auth';

/** Step 2 of "Forgot password": the emailed link opens /reset-password#<token>. */
export default function ResetPassword() {
  const { user, signOut } = useAuth();
  const [token] = useState(() => window.location.hash.slice(1));
  const [form, setForm] = useState({ password: '', confirm: '' });
  const [err, setErr] = useState(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  // Take the token out of the address bar so it isn't left in history or shared by accident.
  useEffect(() => {
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    if (form.password !== form.confirm) return setErr('The two passwords don’t match');
    setBusy(true);
    try {
      await post('/auth/reset-password', { token, password: form.password });
      if (user) signOut(); // old logins stop working after a reset
      setDone(true);
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  if (!token) {
    return (
      <div className="auth-page">
        <div className="card auth-card">
          <h1>Reset link missing</h1>
          <p className="muted">Open the link from your email again, or ask for a new one.</p>
          <Link className="btn btn-dark btn-block" to="/forgot-password">Get a new link</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-page">
      <form className="card auth-card" onSubmit={submit}>
        <h1>Choose a new password</h1>
        {done ? (
          <>
            <div className="alert alert-ok">Your password has been reset. Every device that was logged in has been signed out.</div>
            <Link className="btn btn-dark btn-block" to="/login">Log in</Link>
          </>
        ) : (
          <>
            <p className="muted">Use at least 8 characters. This link works once.</p>
            {err && (
              <div className="alert alert-error">
                {err} {/expired|invalid/i.test(err) && <Link to="/forgot-password">Get a new link</Link>}
              </div>
            )}
            <label>New password
              <input type="password" autoFocus required minLength={8} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </label>
            <label>Type it again
              <input type="password" required minLength={8} autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
            </label>
            <button className="btn btn-dark btn-block" disabled={busy}>{busy ? 'Saving…' : 'Reset password'}</button>
          </>
        )}
      </form>
    </div>
  );
}
