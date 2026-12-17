import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useSocketEvent } from '../lib/socket';

/** A banner for blood donors when someone needs their group. */
export default function BloodAlerts() {
  const { user } = useAuth();
  const [alert, setAlert] = useState(null);
  useSocketEvent('blood:request', (p) => user?.blood_donor && setAlert(p));
  if (!alert) return null;
  return (
    <div className="blood-alert" role="alert">
      <span className="grow">🩸 <b>{alert.blood_group} blood needed</b>{alert.hospital ? ` at ${alert.hospital}` : ' nearby'}. Can you help?</span>
      <Link className="btn btn-sm btn-red" to="/donate" onClick={() => setAlert(null)}>See request</Link>
      <button className="chat-close" aria-label="Dismiss" onClick={() => setAlert(null)}>×</button>
    </div>
  );
}
