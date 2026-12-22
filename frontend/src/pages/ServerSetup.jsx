import { useState } from 'react';
import { connectServer, forgetServer, isApp, savedServer } from '../lib/native';

/** Phone app only: which server it uses, with a way to change it. */
export function ServerNote() {
  if (!isApp || !savedServer()) return null;
  return (
    <p className="muted small center server-note">
      Server: {savedServer().replace(/^https?:\/\//, '')} · <button type="button" className="link-btn" onClick={() => window.confirm('Connect to a different EmCab server? You will be logged out.') && forgetServer()}>Change</button>
    </p>
  );
}

/** Phone app only, first start: which EmCab server to use. */
export default function ServerSetup() {
  const [address, setAddress] = useState('');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      await connectServer(address);
    } catch (e2) {
      setErr(e2.message);
      setBusy(false);
    }
  };

  return (
    <div className="server-setup">
      <form className="card auth-card" onSubmit={submit}>
        <span className="brand-mark">+</span>
        <h1>Connect to EmCab</h1>
        <p className="muted">Enter the phone app address shown when the EmCab server starts.</p>
        {err && <div className="alert alert-error">{err}</div>}
        <label>Server address
          <input required value={address} onChange={(e) => setAddress(e.target.value)} placeholder="192.168.1.5" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        </label>
        <button className="btn btn-red btn-block" disabled={busy}>{busy ? 'Connecting…' : 'Connect'}</button>
      </form>
    </div>
  );
}
