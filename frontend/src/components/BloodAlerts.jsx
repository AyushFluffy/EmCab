import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useSocketEvent } from '../lib/socket';

const day = (s) => new Date(`${s}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/** A banner for blood donors when someone needs their group, and a thank-you when a donation is recorded. */
export default function BloodAlerts() {
  const { user } = useAuth();
  const [alert, setAlert] = useState(null);
  useSocketEvent('blood:request', (p) => user?.blood_donor && setAlert({ kind: 'request', ...p }));
  useSocketEvent('blood:thanks', (p) => setAlert({ kind: 'thanks', ...p }));
  if (!alert) return null;
  return (
    <div className="blood-alert" role="alert">
      {alert.kind === 'thanks' ? (
        <>
          <span className="grow">❤️ <b>Thank you for giving blood!</b> The family recorded your donation{alert.hospital ? ` at ${alert.hospital}` : ''}. You can donate again from {day(alert.next_eligible_on)}.</span>
          <Link className="btn btn-sm btn-red" to="/donate" onClick={() => setAlert(null)}>My donor card</Link>
        </>
      ) : (
        <>
          <span className="grow">🩸 <b>{alert.blood_group} blood needed</b>{alert.hospital ? ` at ${alert.hospital}` : ' nearby'}. Can you help?</span>
          <Link className="btn btn-sm btn-red" to="/donate" onClick={() => setAlert(null)}>See request</Link>
        </>
      )}
      <button className="chat-close" aria-label="Dismiss" onClick={() => setAlert(null)}>×</button>
    </div>
  );
}
