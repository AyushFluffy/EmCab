import { NavLink } from 'react-router-dom';
import { useAuth } from '../lib/auth';

const PATHS = {
  book: 'M12 21s-7-6.200-7-11.500a7 7 0 0 1 14 0C19 14.800 12 21 12 21zM12 6.500v6M9 9.500h6',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  drop: 'M12 3s6.500 7 6.500 11.500a6.500 6.500 0 0 1-13 0C5.500 10 12 3 12 3z',
  wheel: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM3.500 11H10M14 11h6.500M12 14v7',
  chart: 'M5 20V11M12 20V4M19 20v-6',
  pill: 'M10.500 20.500a5 5 0 0 1-7-7l10-10a5 5 0 0 1 7 7zM8.500 8.500l7 7',
  me: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.500-6 8-6s8 2 8 6',
};

/** Phones only: the main pages within thumb reach (wider screens use the top bar). */
export default function TabBar() {
  const { user } = useAuth();
  if (!user) return null;
  const tabs = [
    ...(user.active_role === 'driver'
      ? [['/driver', 'Drive', 'wheel'], ['/driver/trips', 'Trips', 'list']]
      : [...(user.pharmacy ? [['/pharmacy', 'Counter', 'chart']] : []), ['/book', 'Book', 'book'], ['/medicines', 'Medicines', 'pill'], ['/history', 'History', 'list']]),
    ['/donate', 'Blood', 'drop'],
    ...(user.is_admin ? [['/admin', 'Admin', 'chart']] : []),
    ['/profile', 'Profile', 'me'],
  ];
  return (
    <nav className="tabbar" aria-label="Main">
      {tabs.map(([to, label, icon]) => (
        <NavLink key={to} to={to} end>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[icon]} /></svg>
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
