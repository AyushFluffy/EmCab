import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import MapView from '../components/MapView';
import { StatusChip, Stepper, Invoice } from '../components/BookingBits';
import { CaseCard } from '../components/CaseCard';
import { get, post } from '../lib/api';
import { useSocketEvent, useSocketConnected } from '../lib/socket';
import { useAuth } from '../lib/auth';
import Avatar from '../components/Avatar';
import { Medical } from '../components/BookingBits';
import BloodRequest from '../components/BloodRequest';
import { ago, dt, inr, CATEGORY_ICON } from '../lib/format';

export default function BookingLive() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const live = useSocketConnected();
  const [b, setB] = useState(null);
  const [cats, setCats] = useState([]);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [showChange, setShowChange] = useState(false);
  const [fitKey, setFitKey] = useState(0);
  const [showTransfer, setShowTransfer] = useState(false);
  const [hospital, setHospital] = useState({ name: '', pin: null });

  const load = useCallback(async () => {
    try {
      const { booking } = await get(`/bookings/${id}`);
      setB(booking);
      setErr(null);
    } catch (e) {
      setErr(e.message);
    }
  }, [id]);

  useEffect(() => {
    load();
    get('/categories').then((d) => setCats(d.categories)).catch(() => {});
  }, [load]);

  // Fallback refresh in case a socket event is missed (e.g. network blip).
  useEffect(() => {
    if (!b?.is_active) return undefined;
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [b?.is_active, load]);

  useSocketEvent('booking:updated', (p) => {
    if (String(p.booking_id) === String(id)) {
      load().then(() => setFitKey((k) => k + 1));
    }
  });
  useSocketEvent('payment:updated', (p) => {
    if (Number(p.booking_id) === Number(id)) load();
  });
  useSocketEvent('blood:response', (p) => {
    if (Number(p.booking_id) === Number(id)) load();
  });
  useSocketEvent('driver:location', (p) => {
    if (String(p.booking_id) !== String(id)) return;
    if (p.route_id && p.route_id !== b?.route?.id) load(); // the driver took another road: fetch the new route
    setB((cur) => (cur && cur.driver ? { ...cur, driver: { ...cur.driver, lat: p.lat, lng: p.lng, eta_min: p.eta_min, distance_km: p.distance_km, along_km: p.along_km, location_updated_at: p.at } } : cur));
  });

  // Fit map once the booking first loads.
  useEffect(() => {
    if (b) setFitKey((k) => k + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [b?.id, b?.driver_id]);

  const act = async (path, body) => {
    setBusy(true);
    setErr(null);
    try {
      const { booking } = await post(`/bookings/${id}/${path}`, body);
      setB(booking);
      setShowChange(false);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const requestTransfer = async () => {
    setBusy(true);
    setErr(null);
    try {
      const { booking } = await post(`/bookings/${id}/hospital-transfer`, {
        drop_address: hospital.name, drop_lat: hospital.pin?.lat, drop_lng: hospital.pin?.lng,
      });
      setShowTransfer(false);
      setHospital({ name: '', pin: null });
      nav(`/booking/${booking.id}`);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const markers = useMemo(() => {
    if (!b) return [];
    return [
      { id: 'pickup', kind: 'pickup', label: 'P', lat: b.pickup_lat, lng: b.pickup_lng },
      showTransfer && hospital.pin && { id: 'drop', kind: 'drop', label: 'H', ...hospital.pin },
      b.drop_lat != null && { id: 'drop', kind: 'drop', label: 'H', lat: b.drop_lat, lng: b.drop_lng },
      b.driver && b.is_active && b.driver.lat != null && { id: 'driver', kind: 'driver', emoji: CATEGORY_ICON[b.category_code], lat: b.driver.lat, lng: b.driver.lng },
    ].filter(Boolean);
  }, [b, showTransfer, hospital.pin]);

  if (!b) {
    return <div className="page-center">{err ? <div className="alert alert-error">{err}</div> : <div className="spinner" />}</div>;
  }

  const isCitizen = b.citizen_id === user?.id;
  const onSite = b.on_site_only; // First-Aid Bike: treats on the spot, never transports
  const canChange = isCitizen && !b.parent && (onSite ? ['searching', 'accepted'] : ['searching', 'accepted', 'arrived']).includes(b.status);
  const canCancel = isCitizen && ['searching', 'accepted', 'arrived', 'no_driver'].includes(b.status);

  return (
    <div className="split">
      <MapView className="split-map" center={{ lat: b.pickup_lat, lng: b.pickup_lng }} markers={markers} route={b.route} rider={b.route && { id: 'driver', along: b.driver?.along_km }} fitKey={fitKey} onClick={(lat, lng) => showTransfer && setHospital((h) => ({ ...h, pin: { lat, lng } }))} />
      <aside className="sheet">
        <div className="sheet-head">
          <div>
            <div className="muted tiny">{b.is_sos && <b className="text-red">🆘 SOS · </b>}Booking #{b.id} · {dt(b.created_at)}</div>
            <h2 className="sheet-title">{CATEGORY_ICON[b.category_code]} {b.category_name}</h2>
          </div>
          <div className="right">
            <StatusChip status={b.status} onSite={onSite} />
            {b.is_active && <div className={`live ${live ? 'on' : ''}`}>{live ? '● Live' : '○ Reconnecting'}</div>}
          </div>
        </div>

        <Stepper status={b.status} onSite={onSite} />
        {b.parent && (
          <div className="hint">🏥 Hospital transfer after <Link to={`/booking/${b.parent.id}`}>first aid #{b.parent.id}</Link> · fixed price {inr(b.flat_fare)}</div>
        )}
        {err && <div className="alert alert-error">{err}</div>}

        {b.status === 'searching' && (
          <div className="searching">
            <div className="pulse" />
            <div>
              <b>Finding the nearest {b.category_name}…</b>
              <div className="muted small">{b.offered_driver_id ? 'A driver is reviewing your request.' : 'Waiting for an available driver nearby.'}</div>
            </div>
          </div>
        )}

        {b.status === 'no_driver' && (
          <div className="alert alert-warn">
            No {b.category_name} accepted within 5 minutes. Try again, or call <a href="tel:108">108</a>.
            <div className="btn-row">
              <button className="btn btn-dark btn-sm" disabled={busy} onClick={() => act('retry')}>Search again</button>
            </div>
          </div>
        )}

        {b.driver && b.is_active && (
          <div className="driver-card">
            <Avatar url={b.driver.avatar_url} name={b.driver.name} />
            <div className="grow">
              <b>{b.driver.name}</b>
              <div className="muted small">{b.driver.vehicle_number} · {b.driver.category_name}</div>
              {b.route && b.driver.distance_km != null && (
                <div className="muted small">{b.driver.distance_km} km {b.route.approximate ? 'in a straight line (road route unavailable)' : 'by road'} to {b.status === 'picked_up' ? 'hospital' : 'you'}</div>
              )}
              <div className="muted tiny">Location updated {ago(b.driver.location_updated_at)}</div>
            </div>
            <div className="eta">
              {b.driver.eta_min != null ? <><b>{b.driver.eta_min}</b><span>min</span></> : <span className="tiny">—</span>}
            </div>
          </div>
        )}
        {b.driver && b.is_active && (
          <div className="btn-row">
            {b.driver.is_simulated
              ? <div className="hint">📞 Simulated driver, so there is no real number to call.</div>
              : <a className="btn btn-dark grow" href={`tel:${b.driver.phone}`}>📞 Call {b.driver.phone}</a>}
          </div>
        )}
        {b.is_active && user.id === b.citizen_id && user.emergency_contact_phone && (
          <a className="btn btn-ghost btn-block" href={`tel:${user.emergency_contact_phone}`}>📞 Call {user.emergency_contact_name} (emergency contact)</a>
        )}
        {b.is_active && user.id !== b.citizen_id && <Medical m={b.medical} />}
        {b.status === 'arrived' && <div className="alert alert-ok">{onSite ? 'Your first-aid responder is with you and giving first aid.' : 'Your driver has arrived at the pickup point.'}</div>}

        {b.is_active && b.case && <CaseCard c={b.case} vitals />}

        <div className="kv">
          <div><span>Pickup</span><b>{b.pickup_address || `${Number(b.pickup_lat).toFixed(5)}, ${Number(b.pickup_lng).toFixed(5)}`}</b></div>
          {(b.drop_address || b.drop_lat != null) && <div><span>Destination</span><b>{b.drop_address || 'Pinned on map'}</b></div>}
          {b.patient_notes && <div><span>Notes</span><b>{b.patient_notes}</b></div>}
          {b.status !== 'completed' && <div><span>Estimated fare</span><b>{inr(b.estimated_fare)}</b></div>}
          {Number(b.change_fee) > 0 && <div><span>Service change fee</span><b>{inr(b.change_fee)}</b></div>}
        </div>

        {(isCitizen || user.is_admin || b.driver?.user_id === user.id) && <BloodRequest b={b} reload={load} />}

        {showChange && (
          <div className="change-box">
            <b>Change service</b>
            <p className="muted small">A ₹1,000 service-change fee is added. Your current driver will be released and we'll find a new one.</p>
            {cats.filter((c) => c.id !== b.category_id).map((c) => (
              <button key={c.id} className="service-row" disabled={busy} onClick={() => act('change-service', { category_id: c.id })}>
                <span className="service-row-icon">{CATEGORY_ICON[c.code]}</span>
                <span className="grow"><b>{c.name}</b></span>
                <span className="service-row-price">+₹1,000</span>
              </button>
            ))}
            <button className="btn-link" onClick={() => setShowChange(false)}>Keep current service</button>
          </div>
        )}

        {(canChange || canCancel) && !showChange && (
          <div className="btn-row">
            {canChange && <button className="btn btn-ghost grow" disabled={busy} onClick={() => setShowChange(true)}>Change service (+₹1,000)</button>}
            {canCancel && (
              <button
                className="btn btn-outline-red grow"
                disabled={busy}
                onClick={() => window.confirm('Cancel this booking?') && act('cancel', { reason: 'Cancelled by citizen' })}
              >
                Cancel
              </button>
            )}
          </div>
        )}

        {b.status === 'cancelled' && (
          <div className="alert alert-warn">This booking was cancelled {b.cancelled_by ? `by ${b.cancelled_by}` : ''} on {dt(b.cancelled_at)}.</div>
        )}

        {b.status === 'completed' && (
          <>
            <div className="goodluck">
              <div className="goodluck-emoji">💚</div>
              <b>Wishing a speedy recovery — good luck!</b>
              <p className="muted small">{onSite ? 'First aid completed' : 'Trip completed'} {dt(b.completed_at)}{b.driver ? ` with ${b.driver.name}` : ''}.</p>
            </div>
            {isCitizen && b.transfer && (
              <Link className="btn btn-dark btn-block transfer-cta" to={`/booking/${b.transfer.id}`}>🏥 View hospital transfer #{b.transfer.id}</Link>
            )}
            {isCitizen && b.can_request_transfer && !showTransfer && (
              <button className="btn btn-red btn-block btn-lg transfer-cta" onClick={() => setShowTransfer(true)}>
                🏥 Take me to hospital (+{inr(b.transfer_fee)})
              </button>
            )}
            {isCitizen && b.can_request_transfer && showTransfer && (
              <div className="change-box transfer-cta">
                <b>🚐 Take me to hospital</b>
                <p className="muted small">A Mini Van Ambulance will pick the patient up from the same place. This costs an extra {inr(b.transfer_fee)}.</p>
                <input aria-label="Hospital name (optional)" value={hospital.name} onChange={(e) => setHospital((h) => ({ ...h, name: e.target.value }))} placeholder="Hospital name (optional)" maxLength={255} />
                <p className="muted tiny">{hospital.pin ? 'Hospital pin set. Tap the map again to move it.' : 'You can also tap the map to pin the hospital (optional).'}</p>
                <button className="btn btn-red btn-block" disabled={busy} onClick={requestTransfer}>{busy ? 'Requesting…' : `Send Mini Van · ${inr(b.transfer_fee)}`}</button>
                <button className="btn-link" onClick={() => setShowTransfer(false)}>Not now</button>
              </div>
            )}
            <Invoice invoice={b.invoice} booking={b} />
            <div className="btn-row">
              <button className="btn btn-ghost grow" onClick={() => window.print()}>Print / save PDF</button>
              {isCitizen && <Link className="btn btn-dark grow" to="/book">New booking</Link>}
            </div>
          </>
        )}

        {['cancelled', 'no_driver'].includes(b.status) && isCitizen && (
          <button className="btn btn-red btn-block" onClick={() => nav('/book')}>Book again</button>
        )}
      </aside>
    </div>
  );
}
