import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import MapView from '../components/MapView';
import HospitalPicker, { hospitalLabel } from '../components/HospitalPicker';
import { get, post } from '../lib/api';
import { getCurrentPosition } from '../lib/geo';
import { band, coord, inr, wordsFor, BEST_FOR, PET } from '../lib/format';
import { PetPhoto, petLine } from '../components/PetBits';
import Vehicle from '../components/Vehicle';

export default function Book() {
  const nav = useNavigate();
  const { state: fromChat } = useLocation(); // service and notes suggested by the first-aid chat
  const [mode, setMode] = useState('gps'); // gps | manual
  const [pinFor, setPinFor] = useState('pickup'); // which point a map click sets in manual mode
  const [pickup, setPickup] = useState(null);
  const [drop, setDrop] = useState(null);
  const [pickupAddress, setPickupAddress] = useState('');
  const [dropAddress, setDropAddress] = useState('');
  const [hospital, setHospital] = useState(null); // chosen from the list (null = own pin or none)
  const [autoHospital, setAutoHospital] = useState(true); // still the suggestion, not the person's choice
  const [notes, setNotes] = useState(fromChat?.notes || '');
  const [pets, setPets] = useState(!!fromChat?.pets); // booking for a dog or cat instead of a person
  const [petType, setPetType] = useState(null);
  const [petName, setPetName] = useState('');
  const [myPets, setMyPets] = useState([]); // saved profiles
  const [petId, setPetId] = useState(null); // the one travelling, or null for a pet that isn't saved
  const [petTrip, setPetTrip] = useState(null); // a pet trip already on its way
  const [cats, setCats] = useState([]);
  const [estimates, setEstimates] = useState({});
  const [selected, setSelected] = useState(null);
  const [gpsState, setGpsState] = useState({ status: 'idle' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [centerKey, setCenterKey] = useState(0);
  const [demo, setDemo] = useState(false);
  const [transferFee, setTransferFee] = useState(null);
  const [nearby, setNearby] = useState([]);
  const [route, setRoute] = useState(null); // road from pickup to hospital

  // Redirect if a person's trip is active. A pet's trip must not stop someone booking an ambulance.
  useEffect(() => {
    get('/bookings/active').then(({ booking }) => {
      if (booking?.for_pets) setPetTrip(booking);
      else if (booking) nav(`/booking/${booking.id}`, { replace: true });
    }).catch(() => {});
    get('/pets').then((d) => {
      setMyPets(d.pets);
      const want = d.pets.find((p) => p.id === fromChat?.petId) || (d.pets.length === 1 ? d.pets[0] : null);
      setPetId(want?.id ?? null);
    }).catch(() => {});
    get('/categories').then((d) => setCats(d.categories)).catch((e) => setErr(e.message));
    get('/config').then((c) => { setDemo(!!c.demo_mode); setTransferFee(c.hospital_transfer_fee); }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav]);

  useEffect(() => {
    if (!fromChat?.service) return;
    const c = cats.find((x) => x.code === fromChat.service);
    if (c) {
      switchTo(!!c.for_pets);
      setSelected(c.id);
    }
    if (fromChat.notes) setNotes(fromChat.notes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromChat, cats]);

  // Lets SOS use this pin if GPS fails.
  useEffect(() => {
    if (pickup) sessionStorage.setItem('emcab_last_pickup', JSON.stringify(pickup));
  }, [pickup]);

  const locate = useCallback(async () => {
    setGpsState({ status: 'locating' });
    try {
      const p = await getCurrentPosition();
      setPickup({ lat: p.lat, lng: p.lng });
      setGpsState({ status: 'ok', accuracy: p.accuracy });
      setCenterKey((k) => k + 1);
    } catch (e) {
      setGpsState({ status: 'error', message: e.message });
    }
  }, []);

  useEffect(() => {
    if (mode === 'gps') locate();
  }, [mode, locate]);

  // Live estimates for every category whenever the points change (and every 20 s for driver availability).
  useEffect(() => {
    setRoute(null); // the old line no longer matches the pins
    if (!pickup) return undefined;
    let stop = false;
    const load = () =>
      post('/bookings/estimate', {
        pickup_lat: pickup.lat, pickup_lng: pickup.lng, drop_lat: drop?.lat, drop_lng: drop?.lng, for_pets: pets,
      })
        .then(({ estimates, nearby_drivers, route: r }) => {
          if (stop) return;
          setEstimates(Object.fromEntries(estimates.map((e) => [e.category_id, e])));
          setNearby(nearby_drivers || []);
          setRoute(r ? { ...r, id: `${pickup.lat},${pickup.lng}>${drop?.lat},${drop?.lng}` } : null);
        })
        .catch((e) => !stop && setErr(e.message));
    // Demo mode: place simulated drivers around the new pickup first.
    (demo ? post('/demo/spawn', { lat: pickup.lat, lng: pickup.lng }).catch(() => {}) : Promise.resolve()).then(() => !stop && load());
    const t = setInterval(load, 20000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [pickup, drop, demo, pets]);

  const pickHospital = useCallback((h, suggested) => {
    setHospital(h);
    setAutoHospital(suggested);
    setDrop(h ? { lat: h.lat, lng: h.lng } : null);
    setDropAddress(h ? hospitalLabel(h) : '');
  }, []);
  const switchTo = (toPets) => {
    if (toPets === pets) return;
    setPets(toPets);
    setSelected(null);
    setNearby([]);
    pickHospital(null, true); // hospitals and vet clinics are separate lists
  };
  // A destination pinned on the map instead of a listed hospital.
  const pinDrop = (lat, lng) => {
    setDrop({ lat, lng });
    if (hospital) setDropAddress('');
    setHospital(null);
    setAutoHospital(false);
    setPinFor('pickup');
  };
  const clearDrop = () => {
    setDrop(null);
    setDropAddress('');
    setHospital(null);
    setAutoHospital(false);
  };

  const onMapClick = (lat, lng) => {
    if (mode === 'gps' && pinFor === 'pickup') return; // GPS decides pickup in auto mode
    if (pinFor === 'drop') pinDrop(lat, lng);
    else {
      if (!pickup) setCenterKey((k) => k + 1); // zoom in on the first pin
      setPickup({ lat, lng });
    }
  };

  const onDragEnd = (id, lat, lng) => {
    if (id === 'drop') pinDrop(lat, lng);
    if (id === 'pickup') {
      setPickup({ lat, lng });
      setMode('manual');
    }
  };

  const markers = useMemo(
    () => [
      pickup && { id: 'pickup', kind: 'pickup', label: 'P', ...pickup, draggable: true },
      drop && { id: 'drop', kind: 'drop', label: pets ? 'V' : 'H', ...drop, draggable: true },
      ...nearby.map((n, i) => ({ id: `nd${i}-${n.category_code}`, kind: 'driver', vehicle: n.category_code, lat: n.lat, lng: n.lng })),
    ].filter(Boolean),
    [pickup, drop, nearby, pets]
  );

  const book = async () => {
    setErr(null);
    setBusy(true);
    try {
      const { booking } = await post('/bookings', {
        category_id: selected,
        location_mode: mode,
        pickup_lat: pickup.lat, pickup_lng: pickup.lng, pickup_address: pickupAddress,
        drop_lat: drop?.lat, drop_lng: drop?.lng, drop_address: dropAddress,
        patient_notes: notes,
        ...(pets && (petId ? { pet_id: petId } : { pet_type: petType, pet_name: petName })),
      });
      nav(`/booking/${booking.id}`);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const sel = cats.find((c) => c.id === selected);
  const selEst = estimates[selected];
  const { place, Who } = wordsFor(pets ? 'PET_' : '');
  const ready = pickup && selected && (!pets || petId || petType);

  return (
    <div className="split">
      <MapView
        className="split-map"
        center={pickup}
        centerKey={centerKey}
        fitKey={route?.id}
        markers={markers}
        route={selected && cats.find((c) => c.id === selected)?.code === 'FIRST_AID_BIKE' ? null : route}
        onClick={onMapClick}
        onDragEnd={onDragEnd}
      />
      <aside className="sheet">
        <h2 className="sheet-title">{pets ? 'Where is your pet?' : 'Where do you need help?'}</h2>
        <div className="segmented" role="group" aria-label="Who is this for?">
          <button className={pets ? '' : 'on'} aria-pressed={!pets} onClick={() => switchTo(false)}>🧑 For a person</button>
          <button className={pets ? 'on' : ''} aria-pressed={pets} onClick={() => switchTo(true)}>🐾 For a pet</button>
        </div>
        {petTrip && <div className="hint">🐾 Your {petTrip.category_name} is on its way. <Link to={`/booking/${petTrip.id}`}>Track it</Link></div>}
        {demo && (
          <div className="demo-banner">🧪 <b>Demo mode</b> — simulated drivers appear around your pickup and complete the trip automatically.</div>
        )}

        <h3 className="sheet-sub step"><span>1</span>Pickup and {place}</h3>
        <div className="segmented">
          <button className={mode === 'gps' ? 'on' : ''} onClick={() => { setMode('gps'); setPinFor('pickup'); }}>📡 Auto (GPS)</button>
          <button className={mode === 'manual' ? 'on' : ''} onClick={() => { setMode('manual'); setPinFor('pickup'); }}>📌 Manual pin</button>
        </div>

        {mode === 'gps' && (
          <div className="hint">
            {gpsState.status === 'locating' && <><span className="spinner sm" /> Getting your GPS position…</>}
            {gpsState.status === 'ok' && <>✅ Located (±{Math.round(gpsState.accuracy)} m). Drag the red pin to adjust.</>}
            {gpsState.status === 'error' && (
              <span className="text-red">
                {gpsState.message} <button className="btn-link" onClick={locate}>Retry</button> ·{' '}
                <button className="btn-link" onClick={() => setMode('manual')}>Use manual pin</button>
              </span>
            )}
          </div>
        )}
        {mode === 'manual' && (
          <div className="hint">Tap the map to place the <b>{pinFor === 'drop' ? `${place} (blue)` : 'pickup (red)'}</b> pin. Drag pins to fine-tune.</div>
        )}

        <div className="point-row">
          <span className="dot dot-red" />
          <div className="grow">
            <input value={pickupAddress} onChange={(e) => setPickupAddress(e.target.value)} placeholder="Pickup landmark / flat no. (optional)" />
            <div className="muted tiny">{pickup ? coord(pickup) : 'Pickup not set'}</div>
          </div>
        </div>
        <div className="point-row">
          <span className="dot dot-blue" />
          <div className="grow">
            <div className="muted tiny hosp-label">{pets ? 'Vet clinic' : 'Hospital'}</div>
            {drop && !hospital ? (
              <input value={dropAddress} onChange={(e) => setDropAddress(e.target.value)} placeholder="Name of this place (optional)" />
            ) : (
              <HospitalPicker key={place} vet={pets} pickup={pickup} value={hospital} onPick={pickHospital} auto={autoHospital} />
            )}
            <div className="muted tiny">
              {drop && <><button className="btn-link" onClick={clearDrop}>No {place}</button> · </>}
              {!drop && !autoHospital && pickup && <><button className="btn-link" onClick={() => setAutoHospital(true)}>Suggest nearest</button> · </>}
              <button className={`btn-link ${pinFor === 'drop' ? 'text-red' : ''}`} onClick={() => setPinFor(pinFor === 'drop' ? 'pickup' : 'drop')}>
                {pinFor === 'drop' ? 'Tap the map to set the place… (cancel)' : 'Pin another place on the map'}
              </button>
            </div>
          </div>
        </div>

        {route && <div className="hint">🛣️ {route.km} km {route.approximate ? 'in a straight line (road route unavailable)' : 'by road'} from pickup to {place}</div>}

        <h3 className="sheet-sub step"><span>2</span>Choose a service</h3>
        {pets
          ? <p className="muted small step-note">You ride along with your pet. <b>SOS</b> is for people only.</p>
          : <p className="muted small step-note">Not sure which one? Press <b>SOS</b> and the nearest equipped ambulance comes to you.</p>}
        <div className="service-list">
          {cats.filter((c) => !!c.for_pets === pets).map((c) => {
            const e = estimates[c.id];
            return (
              <button key={c.id} className={`service-row ${selected === c.id ? 'on' : ''}`} onClick={() => setSelected(c.id)} disabled={!pickup} aria-pressed={selected === c.id}>
                <span className="veh-slot"><Vehicle code={c.code} driving={selected === c.id} alert={selected === c.id} /></span>
                <span className="grow">
                  <b>{c.name}</b>
                  {BEST_FOR[c.code] && <span className="tiny block">{BEST_FOR[c.code]}</span>}
                  <span className="muted tiny block">
                    {e ? (e.drivers_available ? `${e.drivers_available} nearby · ${e.eta_min} min away` : 'No driver nearby right now') : ''}
                  </span>
                </span>
                <span className="service-row-price">{e ? inr(e.estimated_fare) : band(c)}</span>
              </button>
            );
          })}
        </div>

        {sel?.code === 'FIRST_AID_BIKE' && (
          <div className="alert alert-ok">
            The bike comes to you and gives first aid on the spot. It does not go to a hospital{drop || dropAddress ? ', so your hospital choice is not used' : ''}.
            {transferFee != null && <> If you need one afterwards, tap <b>Take me to hospital</b> and a Mini Van will come for an extra {inr(transferFee)}.</>}
          </div>
        )}
        <h3 className="sheet-sub step"><span>3</span>{pets ? 'About your pet' : 'Tell the crew'}</h3>
        {pets && myPets.length > 0 && (
          <div className="service-list" role="group" aria-label="Which of your pets?">
            {myPets.map((p) => (
              <button key={p.id} className={`service-row ${petId === p.id ? 'on' : ''}`} aria-pressed={petId === p.id} onClick={() => setPetId(p.id)}>
                <PetPhoto pet={p} size={42} />
                <span className="grow"><b>{p.name}</b><span className="muted tiny block">{petLine(p)}</span></span>
              </button>
            ))}
            <button className={`service-row ${petId ? '' : 'on'}`} aria-pressed={!petId} onClick={() => setPetId(null)}>
              <span className="grow"><b>Another pet</b></span>
            </button>
          </div>
        )}
        {pets && !petId && (
          <>
            <div className="segmented three" role="group" aria-label="Which pet?">
              {Object.entries(PET).map(([k, name]) => (
                <button key={k} className={petType === k ? 'on' : ''} aria-pressed={petType === k} onClick={() => setPetType(k)}>{name}</button>
              ))}
            </div>
            <label className="small">Pet's name (optional)
              <input value={petName} onChange={(e) => setPetName(e.target.value)} maxLength={60} />
            </label>
            {myPets.length === 0 && <p className="muted small">Travel often? <Link to="/pets">Save your pet's profile</Link> and pick it next time.</p>}
          </>
        )}
        <label className="small">{Who} notes (optional)
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={pets ? 'e.g. Labrador, 28 kg, limping, nervous with strangers' : 'e.g. 65 y/o, breathing difficulty, 2nd floor no lift'} maxLength={500} />
        </label>

        {err && <div className="alert alert-error">{err}</div>}
        {sel && selEst && selEst.drivers_available === 0 && (
          <div className="alert alert-warn">No {sel.name} is online nearby yet. You can still book — we'll keep searching for 5 minutes.</div>
        )}
        <button className={`btn btn-red btn-block btn-lg book-cta ${ready ? 'sticky-cta' : ''}`} disabled={!ready || busy} onClick={book}>
          {busy ? 'Booking…' : sel && pickup && !ready ? myPets.length ? 'Choose your pet' : 'Choose dog, cat or other' : sel ? `Book ${sel.name}${selEst ? ` · ${inr(selEst.estimated_fare)}` : ''}` : pickup ? 'Choose a service' : 'Set your pickup first'}
        </button>
        <p className="muted tiny center">Estimate is based on road distance, time and location. Final fare uses the actual route.</p>
      </aside>
    </div>
  );
}
