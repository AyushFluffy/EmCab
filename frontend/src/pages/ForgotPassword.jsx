import { useState } from 'react';
import { Link } from 'react-router-dom';
import { post } from '../lib/api';

/** Step 1 of "Forgot password": ask for a reset link by email. */
export default function ForgotPassword() {
  const [identifier, setIdentifier] = useState('');
  const [done, setDone] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      setDone(await post('/auth/forgot-password', { identifier }));
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <form className="card auth-card" onSubmit={submit}>
        <h1>Forgot password?</h1>
        <p className="muted">Enter the email or phone number of your account. We’ll email you a link to choose a new password.</p>
        {err && <div className="alert alert-error">{err}</div>}
        {done ? (
          <>
            <div className="alert alert-ok">{done.message}</div>
            <DevLink url={done.dev_reset_url} />
            <p className="muted small">No email? Check your spam folder, or try again in a few minutes.</p>
            <button type="button" className="btn btn-ghost btn-block" onClick={() => setDone(null)}>Send another link</button>
          </>
        ) : (
          <>
            <label>Email or phone
              <input autoFocus required value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" autoCapitalize="none" />
            </label>
            <button className="btn btn-dark btn-block" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
          </>
        )}
        <p className="muted small center"><Link to="/login">Back to log in</Link></p>
      </form>
    </div>
  );
}

/** Only shown when the server has no email set up and runs in local test mode. */
export function DevLink({ url }) {
  if (!url) return null;
  const path = url.replace(/^https?:\/\/[^/]+/, '');
  return (
    <div className="alert dev-link">
      <b>Test mode:</b> email isn’t set up on this server, so here is the link that would have been emailed.{' '}
      <a href={path}>Open reset link</a>
    </div>
  );
}
