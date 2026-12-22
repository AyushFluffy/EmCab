import { useEffect, useState } from 'react';
import { get } from '../lib/api';

const SUGGEST_KM = 30;

export const hospitalLabel = (h) => (h.area && !h.name.toLowerCase().includes(h.area.toLowerCase()) ? `${h.name}, ${h.area}` : h.name);

/**
 * Choose the destination hospital from the Bengaluru list: nearest suitable ones first, or search
 * by name, area or pincode. `value` is the chosen hospital (or null); onPick(h) sets it.
 * With `vet` it lists vet clinics instead (give it a different key, so the two lists never mix).
 */
export default function HospitalPicker({ pickup, value, onPick, auto, vet = false }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState(null);
  const place = vet ? 'vet clinic' : 'hospital';
  const lat = pickup?.lat;
  const lng = pickup?.lng;

  useEffect(() => {
    if (lat == null) return undefined;
    const t = setTimeout(() => {
      const params = new URLSearchParams({ lat, lng });
      if (vet) params.set('kind', 'vet');
      if (q.trim()) params.set('q', q.trim());
      get(`/hospitals?${params}`).then((d) => { setList(d.hospitals); setErr(null); }).catch((e) => setErr(e.message));
    }, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [lat, lng, q, vet]);

  // Suggest the best nearby hospital until the person picks one themselves (only within 30 km).
  const near = !q && list[0] && list[0].distance_km <= SUGGEST_KM ? list[0] : null;
  useEffect(() => {
    if (auto && near && near.id !== value?.id) onPick(near, true);
    if (auto && !near && value && !q && list.length) onPick(null, true); // pickup moved far away
  }, [auto, near, value, q, list, onPick]);
  const far = !q && list.length > 0 && !near;

  if (!pickup) return <div className="muted tiny">Set the pickup first to see nearby {place}s.</div>;

  return (
    <div className="hosp-picker">
      {value && !open && (
        <div className="hosp-chosen">
          <div className="grow">
            <b>{hospitalLabel(value)}</b>
            <div className="muted tiny"><HospMeta h={value} />{auto ? vet ? ' · suggested' : ' · suggested, nearest suitable' : ''}</div>
          </div>
          <button type="button" className="btn-link" onClick={() => setOpen(true)}>Change</button>
        </div>
      )}
      {(!value || open) && (
        <>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={vet ? 'Search vet clinic by name' : 'Search hospital, area or pincode'} autoFocus={open} />
          {err && <div className="text-red tiny">{err}</div>}
          {far && <div className="muted tiny">The {place} list covers Bengaluru; the nearest is {list[0].distance_km} km away. Pin the place on the map instead, or choose one below.</div>}
          <div className="hosp-list">
            {list.map((h) => (
              <button type="button" key={h.id} className={`hosp-row ${value?.id === h.id ? 'on' : ''}`} onClick={() => { onPick(h, false); setOpen(false); setQ(''); }}>
                <span className="grow">
                  <b>{h.name}</b>
                  <span className="muted tiny block"><HospMeta h={h} /></span>
                </span>
              </button>
            ))}
            {list.length === 0 && <div className="muted tiny">No {place} found{q ? ` for “${q}”` : ' nearby'}.</div>}
          </div>
          {vet && <div className="muted tiny">Clinics from © OpenStreetMap contributors. Call or check the hours before you go.</div>}
          {open && <button type="button" className="btn-link tiny" onClick={() => { setOpen(false); setQ(''); }}>Cancel</button>}
        </>
      )}
    </div>
  );
}

function HospMeta({ h }) {
  return (
    <>
      {h.distance_km != null && `${h.distance_km} km`}
      {h.area && ` · ${h.area}`}
      {h.kind === 'vet' && h.phone && ` · 📞 ${h.phone}`}
      {h.emergency && <span className="chip chip-completed hosp-chip">Emergency</span>}
      {h.speciality && <span className="hosp-spec"> · {h.speciality.length > 40 ? `${h.speciality.slice(0, 40)}…` : h.speciality}</span>}
      {!h.for_ambulance && <span className="chip chip-cancelled hosp-chip">Not for emergencies</span>}
    </>
  );
}
