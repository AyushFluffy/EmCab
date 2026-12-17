import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, post } from '../lib/api';
import { getCurrentPosition } from '../lib/geo';
import { coord } from '../lib/format';
import { useAuth } from '../lib/auth';

const COUNTDOWN = 5;

/** The last pickup the person pinned on the booking page, in case GPS fails. */
const lastPin = () => {
  try {
    return JSON.parse(sessionStorage.getItem('emcab_last_pickup'));
  } catch {
    return null;
  }
};

/** Countdown, then book the nearest ambulance. `notes` is what the person told the chat, passed to the crew. */
export default function Sos({ notes, onClose }) {
  const nav = useNavigate();
  const { user } = useAuth();
  const [left, setLeft] = useState(COUNTDOWN);
  const [place, setPlace] = useState(null); // {lat, lng, mode}
  const [geoErr, setGeoErr] = useState(null);
  const [err, setErr] = useState(null);
  const [sending, setSending] = useState(false);
  const sent = useRef(false);
  const pin = lastPin();

  const locate = useCallback(() => {
    setGeoErr(null);
    getCurrentPosition()
      .then((p) => setPlace((cur) => cur || { lat: p.lat, lng: p.lng, mode: 'gps' }))
      .catch((e) => setGeoErr(e.message));
  }, []);
  useEffect(locate, [locate]);

  // Help is already on the way: show it instead of counting down.
  useEffect(() => {
    get('/bookings/active')
      .then(({ booking }) => {
        if (!booking || sent.current) return;
        sent.current = true;
        onClose();
        nav(`/booking/${booking.id}`);
      })
      .catch(() => {});
  }, [nav, onClose]);

  useEffect(() => {
    if (left <= 0) return undefined;
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);

  const send = useCallback(async (p) => {
    if (sent.current) return; // never book twice
    sent.current = true;
    setSending(true);
    setErr(null);
    try {
      const { booking } = await post('/bookings/sos', { location_mode: p.mode, pickup_lat: p.lat, pickup_lng: p.lng, patient_notes: notes });
      onClose();
      nav(`/booking/${booking.id}`);
    } catch (e) {
      setErr(e.message);
      sent.current = false;
      setSending(false);
    }
  }, [nav, notes, onClose]);

  useEffect(() => {
    if (left <= 0 && place && !err) send(place);
  }, [left, place, err, send]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !sent.current && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="sos-overlay" role="alertdialog" aria-modal="true" aria-label="SOS">
      <div className="sos-box">
        {err ? (
          <>
            <h2>SOS was not sent</h2>
            <p>{err}</p>
            <button className="btn btn-red btn-block btn-lg" onClick={() => send(place)}>Try again</button>
          </>
        ) : geoErr && !place ? (
          <>
            <h2>We can't find your location</h2>
            <p className="small">{geoErr}</p>
            {pin && <button className="btn btn-red btn-block btn-lg" onClick={() => setPlace({ ...pin, mode: 'manual' })}>Use the location I pinned</button>}
            <button className="btn btn-dark btn-block" onClick={locate}>Try GPS again</button>
            <button className="btn btn-ghost btn-block" onClick={() => { onClose(); nav('/book'); }}>Pin my location on the map</button>
          </>
        ) : (
          <>
            <div className="sos-count">{sending || left <= 0 ? <span className="spinner" /> : left}</div>
            <h2>{sending ? 'Sending an ambulance…' : left > 0 ? 'Sending the nearest ambulance' : 'Finding your location…'}</h2>
            <p className="small">{place ? `📍 ${coord(place)}` : '📡 Getting your location…'}</p>
            <p className="muted small">This books an equipped ambulance, usually from ₹3,000. You can cancel until the patient is on board.</p>
            {notes && <p className="muted small">The crew will also see what you told the chat: “{notes.length > 90 ? `${notes.slice(0, 90)}…` : notes}”</p>}
            {!sending && place && left > 0 && <button className="btn btn-red btn-block btn-lg" onClick={() => send(place)}>Send now</button>}
          </>
        )}
        <a className="btn btn-dark btn-block" href="tel:108">📞 Call 108</a>
        {user?.emergency_contact_phone && <a className="btn btn-ghost btn-block" href={`tel:${user.emergency_contact_phone}`}>📞 Call {user.emergency_contact_name}</a>}
        {!sending && <button className="btn btn-ghost btn-block btn-lg" onClick={onClose}>Cancel</button>}
      </div>
    </div>
  );
}
