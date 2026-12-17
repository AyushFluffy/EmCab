import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth, homeFor } from '../lib/auth';
import Avatar from './Avatar';

export default function NavBar() {
  const { user, signOut, switchRole } = useAuth();
  const nav = useNavigate();
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  const doSwitch = async (role) => {
    setErr(null);
    setBusy(true);
    try {
      const u = await switchRole(role);
      nav(homeFor(u));
    } catch (e) {
      setErr(e.message);
      setTimeout(() => setErr(null), 4000);
    } finally {
      setBusy(false);
    }
  };

  return (
    <header className="topbar">
      <Link to={homeFor(user)} className="brand">
        <span className="brand-mark">+</span>
        <span>Em<b>Cab</b></span>
      </Link>
      <nav className="topnav">
        {user ? (
          <>
            {user.is_admin && <NavLink to="/admin">Admin</NavLink>}
            {user.active_role === 'citizen' && (
              <>
                <NavLink to="/book">Book</NavLink>
                <NavLink to="/history">History</NavLink>
              </>
            )}
            {user.active_role === 'driver' && (
              <>
                <NavLink to="/driver" end>Drive</NavLink>
                <NavLink to="/driver/trips">Trips</NavLink>
              </>
            )}
            {user.driver ? (
              <div className="role-switch" role="group" aria-label="Switch role">
                <button disabled={busy} className={user.active_role === 'citizen' ? 'on' : ''} onClick={() => doSwitch('citizen')}>Citizen</button>
                <button disabled={busy} className={user.active_role === 'driver' ? 'on' : ''} onClick={() => doSwitch('driver')}>Driver</button>
              </div>
            ) : (
              !user.is_admin && <NavLink to="/driver/register">Become a driver</NavLink>
            )}
            <NavLink to="/profile" className="nav-me" aria-label="Your profile" title={user.email}>
              <Avatar url={user.avatar_url} name={user.full_name} size={34} />
            </NavLink>
            <button className="btn-link nav-logout" onClick={() => { signOut(); nav('/'); }}>
              Log out
            </button>
          </>
        ) : (
          <>
            <NavLink to="/login">Log in</NavLink>
            <Link to="/register" className="btn btn-sm btn-dark">Sign up</Link>
          </>
        )}
      </nav>
      {err && <div className="toast toast-error">{err}</div>}
    </header>
  );
}
