import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth, homeFor } from '../lib/auth';
import { useTheme } from '../lib/theme';
import Avatar from './Avatar';

export default function NavBar() {
  const { user, signOut, switchRole } = useAuth();
  const nav = useNavigate();
  const [theme, toggleTheme] = useTheme();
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
            {user.is_admin && <NavLink to="/admin" className="nav-page">Admin</NavLink>}
            {user.pharmacy && <NavLink to="/pharmacy" className="nav-page">Pharmacy</NavLink>}
            {user.active_role === 'citizen' && (
              <>
                <NavLink to="/book" className="nav-page">Book</NavLink>
                <NavLink to="/medicines" className="nav-page">Medicines</NavLink>
                <NavLink to="/history" className="nav-page">History</NavLink>
              </>
            )}
            {user.active_role === 'driver' && (
              <>
                <NavLink to="/driver" end className="nav-page">Drive</NavLink>
                <NavLink to="/driver/trips" className="nav-page">Trips</NavLink>
              </>
            )}
            {user.driver ? (
              <div className="role-switch" role="group" aria-label="Switch role">
                <button disabled={busy} className={user.active_role === 'citizen' ? 'on' : ''} onClick={() => doSwitch('citizen')}>Citizen</button>
                <button disabled={busy} className={user.active_role === 'driver' ? 'on' : ''} onClick={() => doSwitch('driver')}>Driver</button>
              </div>
            ) : (
              !user.is_admin && !user.pharmacy && <NavLink to="/driver/register">Become a driver</NavLink>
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
            <Link to="/register" className="btn btn-sm btn-red">Sign up</Link>
          </>
        )}
        <button className="theme-btn" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Use light mode' : 'Use dark mode'} title={theme === 'dark' ? 'Light mode' : 'Dark mode'}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            {theme === 'dark'
              ? <path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.400 1.400M17.600 17.600L19 19M19 5l-1.400 1.400M6.400 17.600L5 19" />
              : <path d="M20 14.500A8.500 8.500 0 0 1 9.500 4 8.500 8.500 0 1 0 20 14.500z" />}
          </svg>
        </button>
      </nav>
      {err && <div className="toast toast-error">{err}</div>}
    </header>
  );
}
