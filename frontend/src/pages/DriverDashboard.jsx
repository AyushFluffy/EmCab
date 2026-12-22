import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MapView from '../components/MapView';
import { Link } from 'react-router-dom';
import { Medical, StatusChip, Stepper } from '../components/BookingBits';
import { PetCard } from '../components/PetBits';
import { CaseCard, SeverityChip } from '../components/CaseCard';
import { get, patch, post } from '../lib/api';
import { useSocketEvent, useSocketConnected } from '../lib/socket';
import BloodRequest from '../components/BloodRequest';
import { geoErrorMessage, kmBetween } from '../lib/geo';
import { splitRoute } from '../lib/route';
import { ago, coord, directionsUrl, inr, isPet, petLabel, wordsFor } from '../lib/format';
import Vehicle from '../components/Vehicle';

const SEND_EVERY_MS = 3000;
const HEARTBEAT_MS = 60000; // re-send when parked, so a still driver keeps receiving requests
// Simulated drive: one step per second, each covering the same road distance.
const driveSteps = (km) => Math.min(40, Math.max(15, Math.ceil(km / 0.15)));

// The simulated position survives a page refresh during the trip.
const simKey = (id) => `emcab_sim_${id}`;
const readSim = (id) => {
  try {
    return JSON.parse(sessionStorage.getItem(simKey(id)));
  } catch {
    return null;
  }
};

function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.35, 0.7].forEach((t) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      o.connect(g);
      g.connect(ctx.destination);
      g.gain.setValueAtTime(0.25, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.3);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.3);
    });
  } catch {
    /* audio not available */
  }
}

/** Streams the device's real GPS position to the server while mounted (not during a simulated drive). */
function useDriverGps(paused) {
  const [gps, setGps] = useState({ status: 'starting' });
  const last = useRef(0);
  const pending = useRef(null);
  const fix = useRef(null); // latest real position
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const sendRef = useRef(null);

  useEffect(() => {
    if (!('geolocation' in navigator)) {
      setGps({ status: 'error', message: 'This device/browser has no GPS support.' });
      return undefined;
    }
    const send = (p) => {
      if (pausedRef.current) return;
      last.current = Date.now();
      post('/drivers/me/location', p)
        .then(() => setGps((g) => ({ ...g, sentAt: new Date().toISOString(), sendError: null })))
        .catch((e) => setGps((g) => ({ ...g, sendError: e.message })));
    };
    sendRef.current = send;
    const beat = setInterval(() => fix.current && Date.now() - last.current >= HEARTBEAT_MS && send(fix.current), 5000);
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const p = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy };
        fix.current = p;
        setGps((g) => ({ ...g, status: 'ok', ...p, message: null }));
        const wait = SEND_EVERY_MS - (Date.now() - last.current);
        clearTimeout(pending.current);
        if (wait <= 0) send(p);
        else pending.current = setTimeout(() => send(p), wait);
      },
      (e) => setGps((g) => ({ ...g, status: 'error', message: geoErrorMessage(e, true) })),
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 }
    );
    return () => {
      navigator.geolocation.clearWatch(id);
      clearTimeout(pending.current);
      clearInterval(beat);
    };
  }, []);
  useEffect(() => {
    if (!paused && fix.current) sendRef.current?.(fix.current);
  }, [paused]);
  return gps;
}

export default function DriverDashboard() {
  const live = useSocketConnected();
  const [state, setState] = useState(null); // {driver, offer, active}
  const [simPos, setSimPos] = useState(null); // position during a simulated drive
  const [drive, setDrive] = useState(null); // {tripId, points, km, start, step, steps} while simulating
  const gps = useDriverGps(!state || !!simPos);
  const [demo, setDemo] = useState(false);
  const [stats, setStats] = useState(null);
  const [done, setDone] = useState(null); // the trip just finished
  const [ticked, setTicked] = useState([]);
  const [manualPos, setManualPos] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [report, setReport] = useState({ description: '', treatment_given: '', hospital_name: '' });
  const [fitKey, setFitKey] = useState(0);
  const lastOfferId = useRef(null);

  const load = useCallback(async () => {
    try {
      const d = await get('/drivers/me/current');
      setState(d);
      setSimPos(d.active ? readSim(d.active.id) : null);
      if (d.offer) {
        setCountdown(d.offer.expires_in_sec);
        if (lastOfferId.current !== d.offer.id) {
          lastOfferId.current = d.offer.id;
          beep();
          setFitKey((k) => k + 1);
        }
      } else {
        lastOfferId.current = null;
      }
    } catch (e) {
      setErr(e.message);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [load]);

  useSocketEvent('booking:offer', load);
  useSocketEvent('booking:offer_revoked', load);
  useSocketEvent('booking:updated', load);
  useSocketEvent('blood:response', load);

  useEffect(() => {
    if (!state?.offer) return undefined;
    const t = setInterval(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [state?.offer]);

  useEffect(() => {
    get('/config').then((c) => setDemo(!!c.demo_mode)).catch(() => {});
  }, []);

  // Today's numbers and recent trips, refreshed whenever a trip ends.
  const activeId = state?.active?.id;
  useEffect(() => {
    if (!activeId) get('/drivers/me/trips').then(setStats).catch(() => {});
  }, [activeId]);

  // Start each trip with an empty checklist; simulated cases come with a suggested report to edit.
  useEffect(() => {
    const trip = state?.active;
    setTicked([]);
    setDrive(null);
    if (trip) setDone(null);
    setReport({ description: trip?.case?.outcome || '', treatment_given: '', hospital_name: trip?.drop_address || '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  const toggleStep = (step) => {
    const all = state.active.case.care_steps;
    const next = all.filter((s) => (s === step ? !ticked.includes(s) : ticked.includes(s)));
    setTicked(next);
    setReport((r) => ({ ...r, treatment_given: next.join('. ') }));
  };

  // Simulated drive: follow the road to the target, posting each position like real GPS.
  useEffect(() => {
    if (!drive) return undefined;
    const t = setTimeout(async () => {
      const f = Math.min(1, (drive.step + 1) / drive.steps);
      const [lat, lng] = f < 1 ? splitRoute(drive.points, drive.start + (drive.km - drive.start) * f).at : drive.points[drive.points.length - 1];
      const p = { lat, lng };
      sessionStorage.setItem(simKey(drive.tripId), JSON.stringify(p));
      setSimPos(p);
      try {
        const { eta_min, distance_km, along_km, route_id } = await post('/drivers/me/location', { ...p, accuracy: 5 });
        setState((s) => (s?.active?.driver
          ? { ...s, active: { ...s.active, driver: { ...s.active.driver, eta_min, distance_km, along_km } } }
          : s));
        if (route_id && route_id !== drive.routeId) load(); // the server has a newer road

        setDrive((cur) => (cur && f < 1 ? { ...cur, step: cur.step + 1 } : null));
      } catch (e) {
        setErr(e.message);
        setDrive(null);
      }
    }, 1000);
    return () => clearTimeout(t);
  }, [drive, load]);

  const run = async (fn) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setErr(e.message);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const toggleOnline = () => run(() => patch('/drivers/me/status', { is_online: !state.driver.is_online }));
  const bookingAction = (id, action, body) => run(async () => {
    setDrive(null);
    const { booking } = await post(`/bookings/${id}/${action}`, body);
    if (action === 'complete') {
      if (simPos && gps.status !== 'ok') setManualPos(simPos); // no GPS: stay where the drive ended
      sessionStorage.removeItem(simKey(id));
      setDone(booking);
    }
    setFitKey((k) => k + 1);
  });
  const askForCase = () => run(() => post('/demo/case'));

  // If the browser can't give GPS, the driver can set their position by tapping the map.
  const gpsOk = gps.status === 'ok';
  // No GPS after a refresh: carry on from the position the server saved a moment ago.
  const saved = state?.driver;
  const savedOk = saved?.current_lat != null && Date.now() - new Date(saved.location_updated_at).getTime() < 240000;
  useEffect(() => {
    if (gps.status === 'error' && !manualPos && savedOk) setManualPos({ lat: Number(saved.current_lat), lng: Number(saved.current_lng) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gps.status, savedOk]);
  const driverPos = simPos || (gpsOk ? { lat: gps.lat, lng: gps.lng } : manualPos);
  const setManual = (lat, lng) => {
    if (gpsOk || simPos) return;
    setManualPos({ lat, lng });
    post('/drivers/me/location', { lat, lng }).then(() => setErr(null)).catch((e) => setErr(e.message));
  };
  useEffect(() => {
    if (gpsOk || simPos || !manualPos) return undefined;
    const t = setInterval(() => post('/drivers/me/location', manualPos).catch(() => {}), 60000); // stay matchable
    return () => clearInterval(t);
  }, [gpsOk, manualPos, simPos]);
  const job = state?.active || state?.offer;

  const markers = useMemo(() => {
    const m = [];
    // Wait for the profile: a marker keeps the drawing it was first given.
    if (driverPos && state) m.push({ id: 'me', kind: 'me', vehicle: state.driver.category_code, alert: !!state.active, ...driverPos });
    if (job) {
      m.push({ id: 'pickup', kind: 'pickup', label: 'P', lat: job.pickup_lat, lng: job.pickup_lng });
      if (job.drop_lat != null) m.push({ id: 'drop', kind: 'drop', label: isPet(state?.driver.category_code) ? 'V' : 'H', lat: job.drop_lat, lng: job.drop_lng });
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driverPos?.lat, driverPos?.lng, state?.driver.category_code, job?.id, job?.status]);

  // Centre on the driver the first time GPS locks.
  const [centerKey, setCenterKey] = useState(0);
  const locked = useRef(false);
  useEffect(() => {
    if (driverPos && !locked.current) {
      locked.current = true;
      setCenterKey((k) => k + 1);
    }
  }, [driverPos]);

  if (!state) return <div className="page-center">{err ? <div className="alert alert-error">{err}</div> : <div className="spinner" />}</div>;

  const d = state.driver;
  const a = state.active;
  const o = state.offer;
  const navTarget = a && (a.status === 'picked_up' && a.drop_lat != null ? { lat: a.drop_lat, lng: a.drop_lng } : { lat: a.pickup_lat, lng: a.pickup_lng });
  const driving = a && (a.status === 'accepted' || (a.status === 'picked_up' && a.drop_lat != null)); // on the road right now
  const atTarget = driving && driverPos && kmBetween(driverPos, navTarget) < 0.05;
  const offerKm = o?.approach_km ?? null; // by road
  const offerTripKm = o?.trip_km ?? null;
  const startDrive = () => {
    const { id: routeId, points, km } = a.route;
    const start = a.driver.along_km;
    setDrive({ tripId: a.id, routeId, points, km, start, step: 0, steps: driveSteps(km - start) });
  };
  const { who, Who, place } = wordsFor(d.category_code);
  const today = stats?.trips.filter((t) => t.status === 'completed' && new Date(t.completed_at).toDateString() === new Date().toDateString()) || [];

  return (
    <div className="split">
      <MapView className="split-map" center={driverPos} centerKey={centerKey} markers={markers} route={a ? a.route : o?.route} rider={a?.route && { id: 'me', along: a.driver?.along_km }} fitKey={fitKey} onClick={setManual} />
      <aside className="sheet">
        <div className="sheet-head">
          <span className="veh-slot"><Vehicle code={d.category_code} driving={!!driving} alert={!!a} /></span>
          <div className="grow">
            <div className="muted tiny">{d.category_name} · {d.vehicle_number}</div>
            <h2 className="sheet-title">{d.is_online ? "You're online" : "You're offline"}</h2>
          </div>
          <button className={`toggle ${d.is_online ? 'on' : ''}`} disabled={busy || !!a} onClick={toggleOnline} aria-label="Toggle online">
            <span />
          </button>
        </div>

        <div className={`gps-box ${gps.status}`}>
          {simPos && <>🧪 Simulated drive · {coord(simPos)}</>}
          {!simPos && gps.status === 'starting' && <><span className="spinner sm" /> Waiting for GPS…</>}
          {!simPos && gps.status === 'ok' && (
            <>📡 GPS {coord(gps)} (±{Math.round(gps.accuracy)} m) · sent {ago(gps.sentAt)}</>
          )}
          {!simPos && gps.status === 'error' && !manualPos && (
            <span className="text-red">{gps.message} <b>Or tap the map to set your position manually.</b></span>
          )}
          {!simPos && gps.status === 'error' && manualPos && (
            <>📍 Manual position {coord(manualPos)} · tap the map to move</>
          )}
          {gps.sendError && <div className="text-red tiny">Upload failed: {gps.sendError}</div>}
          <div className={`live ${live ? 'on' : ''}`}>{live ? '● Connected' : '○ Reconnecting'}</div>
        </div>
        {err && <div className="alert alert-error">{err}</div>}

        {!d.is_online && !a && (
          <p className="muted">Go online to receive emergency requests near you. Keep this page open — your live location is shared only while you use it.</p>
        )}
        {d.is_online && !a && !o && (
          <div className="searching">
            <Vehicle code={d.category_code} scale={0.7} />
            <div><b>Waiting for requests…</b><div className="muted small">You'll hear a tone when a booking comes in.</div></div>
          </div>
        )}
        {demo && d.is_online && !a && !o && (
          <div className="demo-banner">
            🧪 <b>Demo mode</b>: simulated {d.category_name} cases arrive by themselves while you are online. They pause after three you do not accept.
            <button className="btn btn-dark btn-block" disabled={busy} onClick={askForCase}>Send me a case now</button>
          </div>
        )}

        {done && !a && (
          <div className="goodluck">
            <b>✅ Case #{done.id} closed</b>
            <p className="small">{done.case?.title || done.category_name}</p>
            <p className="muted small">{inr(done.final_fare)} billed · {done.invoice?.distance_km} km · {Math.round(done.invoice?.duration_min)} min</p>
            <div className="btn-row">
              <Link className="btn btn-dark grow" to={`/booking/${done.id}`}>View invoice & report</Link>
              <button className="btn btn-ghost" onClick={() => setDone(null)}>Close</button>
            </div>
          </div>
        )}

        {o && (
          <div className="offer">
            <div className="offer-head">
              <b>{o.is_sos ? '🆘 SOS' : '🚨 New'} {o.parent_booking_id ? 'hospital transfer' : o.category_name} request</b>
              <span className={`countdown ${countdown <= 10 ? 'urgent' : ''}`}>{countdown}s</span>
            </div>
            <CaseCard c={o.case} name={o.for_pets ? o.pet_name || 'Pet' : o.citizen_name} />
            <Medical m={o.medical} />
            <PetCard p={o.pet} />
            <div className="kv">
              {!o.case && <div><span>{Who === 'Pet' ? 'Pet owner' : 'Patient contact'}</span><b>{o.citizen_name}</b></div>}
              {offerKm != null && <div><span>Distance to {who}</span><b>{offerKm.toFixed(1)} km</b></div>}
              <div><span>Pickup</span><b>{o.pickup_address || coord({ lat: o.pickup_lat, lng: o.pickup_lng })}</b></div>
              {o.drop_address && <div><span>Destination</span><b>{o.drop_address}{offerTripKm != null ? ` (${offerTripKm.toFixed(1)} km)` : ''}</b></div>}
              {petLabel(o) && <div><span>Pet</span><b>{petLabel(o)}</b></div>}
              {o.patient_notes && <div><span>Notes</span><b>{o.patient_notes}</b></div>}
              <div><span>Est. fare</span><b>{inr(o.estimated_fare)}</b></div>
            </div>
            <div className="btn-row">
              <button className="btn btn-ghost grow" disabled={busy} onClick={() => bookingAction(o.id, 'reject')}>Reject</button>
              <button className="btn btn-red grow" disabled={busy || countdown === 0} onClick={() => bookingAction(o.id, 'accept')}>Accept</button>
            </div>
          </div>
        )}

        {a && (
          <div className="active-trip">
            <div className="sheet-head">
              <b>Trip #{a.id}{a.is_sos && <span className="text-red"> · 🆘 SOS</span>}</b>
              <StatusChip status={a.status} onSite={a.on_site_only} pet={a.for_pets} />
            </div>
            <Stepper status={a.status} onSite={a.on_site_only} pet={a.for_pets} />
            {a.parent && <div className="hint">🏥 Hospital transfer: the patient already received first aid on the spot.</div>}
            <CaseCard c={a.case} name={a.for_pets ? a.pet_name || 'Pet' : a.citizen_name} kit={a.status === 'accepted'} vitals={a.status !== 'accepted'} />
            <Medical m={a.medical} />
            <PetCard p={a.pet} />
            {!a.for_pets && <BloodRequest b={a} reload={load} />}
            <div className="kv">
              <div><span>{Who === 'Pet' ? 'Pet owner' : 'Patient contact'}</span><b>{a.citizen_name} · {a.is_simulated_patient ? 'simulated, no phone' : <a href={`tel:${a.citizen_phone}`}>{a.citizen_phone}</a>}</b></div>
              <div><span>Pickup</span><b>{a.pickup_address || coord({ lat: a.pickup_lat, lng: a.pickup_lng })}</b></div>
              {(a.drop_address || a.drop_lat != null) && <div><span>Destination</span><b>{a.drop_address || 'Pinned on map'}</b></div>}
              {petLabel(a) && <div><span>Pet</span><b>{petLabel(a)}</b></div>}
              {a.patient_notes && <div><span>Notes</span><b>{a.patient_notes}</b></div>}
              <div><span>Est. fare</span><b>{inr(a.estimated_fare)}</b></div>
              {driving && a.driver?.eta_min != null && <div><span>{a.status === 'picked_up' ? `ETA to ${place}` : `ETA to ${who}`}</span><b>{a.driver.eta_min} min ({a.driver.distance_km} km{a.route && !a.route.approximate ? ' by road' : ''})</b></div>}
            </div>
            {driving && a.case && a.is_simulated_patient && (atTarget ? (
              <div className="alert alert-ok">{a.status === 'accepted' ? `You have reached the ${who}.` : `You have reached ${a.drop_address || `the ${place}`}. Finish the report to close the case.`}</div>
            ) : drive ? (
              <div>
                <div className="small"><b>Driving to {a.status === 'accepted' ? `the ${who}` : `the ${place}`}…</b></div>
                <div className="drive-bar"><i style={{ width: `${(drive.step / drive.steps) * 100}%` }} /></div>
                <button className="btn-link" onClick={() => setDrive(null)}>Stop</button>
              </div>
            ) : (
              <button
                className="btn btn-ghost btn-block"
                disabled={!driverPos || a.driver?.along_km == null}
                onClick={startDrive}
              >
                ▶ Simulate the drive to {a.status === 'accepted' ? `the ${who}` : `the ${place}`}
              </button>
            ))}
            {a.case && a.status !== 'accepted' && (
              <div className="care">
                <b>Care checklist</b> <span className="muted tiny">{ticked.length} of {a.case.care_steps.length} done</span>
                {a.case.care_steps.map((s) => (
                  <label key={s}><input type="checkbox" checked={ticked.includes(s)} onChange={() => toggleStep(s)} />{s}</label>
                ))}
              </div>
            )}
            {driving && !a.is_simulated_patient && (
              <a className="btn btn-ghost btn-block" target="_blank" rel="noreferrer" href={directionsUrl(navTarget, driverPos)}>
                🧭 Navigate in Google Maps
              </a>
            )}
            {a.status === 'accepted' && (
              <button className="btn btn-dark btn-block btn-lg" disabled={busy} onClick={() => bookingAction(a.id, 'arrived')}>I've arrived at pickup</button>
            )}
            {a.status === 'arrived' && !a.on_site_only && (
              <button className="btn btn-dark btn-block btn-lg" disabled={busy} onClick={() => bookingAction(a.id, 'picked-up')}>{Who} on board</button>
            )}
            {(a.status === 'picked_up' || (a.on_site_only && a.status === 'arrived')) && (
              <form
                className="report-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  bookingAction(a.id, 'complete', report);
                }}
              >
                <b>{a.on_site_only ? 'First-aid report' : a.for_pets ? 'Trip report' : 'Post-treatment report'}</b>
                <label>Description of condition & outcome *
                  <textarea required rows={3} value={report.description} onChange={(e) => setReport({ ...report, description: e.target.value })} />
                </label>
                <label>{a.on_site_only ? 'First aid given' : 'Care given en route'}
                  <textarea rows={2} value={report.treatment_given} onChange={(e) => setReport({ ...report, treatment_given: e.target.value })} placeholder={a.on_site_only ? 'e.g. Wound cleaned and dressed, BP checked' : a.for_pets ? 'e.g. Kept calm in a carrier, oxygen given' : 'e.g. Oxygen 4 L/min, BP monitored'} />
                </label>
                {!a.on_site_only && (
                  <label>Handed over at ({place})
                    <input value={report.hospital_name} onChange={(e) => setReport({ ...report, hospital_name: e.target.value })} />
                  </label>
                )}
                <button className="btn btn-red btn-block btn-lg" disabled={busy}>{a.on_site_only ? 'Finish first aid & generate invoice' : 'Complete trip & generate invoice'}</button>
              </form>
            )}
          </div>
        )}

        {!a && stats && (
          <>
            <h3 className="sheet-sub">Today</h3>
            <div className="stats">
              <div className="stat"><span>Cases completed</span><b>{today.length}</b></div>
              <div className="stat"><span>Total billed</span><b>{inr(today.reduce((n, t) => n + Number(t.final_fare), 0))}</b></div>
            </div>
            {stats.trips.slice(0, 3).map((t) => (
              <Link key={t.id} to={`/booking/${t.id}`} className="service-row">
                <span className="grow"><b>{t.case_title || t.category_name}</b><span className="muted tiny block">{t.citizen_name} · #{t.id}</span></span>
                <SeverityChip severity={t.case_severity} />
                <span className="service-row-price">{inr(t.final_fare)}</span>
              </Link>
            ))}
          </>
        )}
      </aside>
    </div>
  );
}
