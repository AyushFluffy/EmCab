import { useLayoutEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth, homeFor } from './lib/auth';
import NavBar from './components/NavBar';
import TabBar from './components/TabBar';
import HelpButtons from './components/HelpButtons';
import Landing from './pages/Landing';
import Login from './pages/Login';
import Register from './pages/Register';
import DriverRegister from './pages/DriverRegister';
import Book from './pages/Book';
import BookingLive from './pages/BookingLive';
import History from './pages/History';
import DriverDashboard from './pages/DriverDashboard';
import DriverTrips from './pages/DriverTrips';
import Admin from './pages/Admin';
import Profile from './pages/Profile';
import Pets from './pages/Pets';
import Donate from './pages/Donate';
import Pay from './pages/Pay';
import Medicines from './pages/Medicines';
import Pharmacy from './pages/Pharmacy';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
import { isApp } from './lib/native';
import BloodAlerts from './components/BloodAlerts';

function Guard({ children, role, admin, pharmacy }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="page-center"><div className="spinner" /></div>;
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  if (admin && !user.is_admin) return <Navigate to={homeFor(user)} replace />;
  if (pharmacy && !user.pharmacy) return <Navigate to={homeFor(user)} replace />;
  if (role && user.active_role !== role) return <Navigate to={homeFor(user)} replace />;
  return children;
}

function GuestOnly({ children }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  return user ? <Navigate to={homeFor(user)} replace /> : children;
}

export default function App() {
  // Every page opens at the top; on phones it would otherwise keep the last page's scroll and hide the map.
  const { pathname } = useLocation();
  useLayoutEffect(() => { window.scrollTo(0, 0); }, [pathname]); // braces matter: newer Chrome returns a promise here

  return (
    <>
      <NavBar />
      <main className="app-main">
        <Routes>
          <Route path="/" element={isApp ? <GuestOnly><Landing /></GuestOnly> : <Landing />} />
          <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
          <Route path="/forgot-password" element={<GuestOnly><ForgotPassword /></GuestOnly>} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/register" element={<GuestOnly><Register /></GuestOnly>} />
          <Route path="/driver/register" element={<DriverRegister />} />
          <Route path="/book" element={<Guard role="citizen"><Book /></Guard>} />
          <Route path="/booking/:id" element={<Guard><BookingLive /></Guard>} />
          <Route path="/history" element={<Guard role="citizen"><History /></Guard>} />
          <Route path="/driver" element={<Guard role="driver"><DriverDashboard /></Guard>} />
          <Route path="/driver/trips" element={<Guard role="driver"><DriverTrips /></Guard>} />
          <Route path="/pay/:id" element={<Guard role="citizen"><Pay /></Guard>} />
          <Route path="/medicines" element={<Guard role="citizen"><Medicines /></Guard>} />
          <Route path="/pharmacy" element={<Guard pharmacy><Pharmacy /></Guard>} />
          <Route path="/donate" element={<Guard><Donate /></Guard>} />
          <Route path="/pets" element={<Guard><Pets /></Guard>} />
          <Route path="/profile" element={<Guard><Profile /></Guard>} />
          <Route path="/admin" element={<Guard admin><Admin /></Guard>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <TabBar />
      <HelpButtons />
      <BloodAlerts />
    </>
  );
}
