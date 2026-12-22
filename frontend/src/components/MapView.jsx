import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { splitRoute } from '../lib/route';
import { hasVehicle, vehicleSize, vehicleSvg } from '../lib/vehicles';

/**
 * One map component, two providers:
 *  - Google Maps JavaScript API when VITE_GOOGLE_MAPS_API_KEY is set
 *  - OpenStreetMap via Leaflet otherwise (no key needed)
 *
 * Props:
 *  center      {lat,lng} initial / re-centre point (re-centres when centerKey changes)
 *  markers     [{id, lat, lng, kind: 'pickup'|'drop'|'driver'|'me', label?, draggable?,
 *               vehicle?: service code to draw, alert?: flash its warning lights}]
 *  route       {id, points: [[lat,lng], …], approximate} road line to draw (dashed when it is only a straight line)
 *  rider       {id: marker id, along: km} the marker travelling on `route`; it glides along the road between GPS fixes
 *  onClick     (lat, lng) => void
 *  onDragEnd   (id, lat, lng) => void
 *  fitKey      when this value changes, the map fits all markers
 */
const GKEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
const COLORS = { pickup: '#E11D2E', drop: '#2563EB', driver: '#0B0B0C', me: '#0B0B0C' };
const GLIDE_MS = 1300; // just under the time between two GPS fixes of a simulated drive
const VEHICLE_SCALE = 0.7;

let googlePromise = null;
function loadGoogle() {
  if (window.google?.maps) return Promise.resolve(window.google);
  if (!googlePromise) {
    googlePromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(GKEY)}&v=weekly`;
      s.async = true;
      s.onload = () => resolve(window.google);
      s.onerror = () => {
        googlePromise = null;
        reject(new Error('Google Maps failed to load'));
      };
      document.head.appendChild(s);
    });
  }
  return googlePromise;
}

function leafletIcon(m) {
  if (hasVehicle(m.vehicle)) {
    const { width, height } = vehicleSize(m.vehicle, VEHICLE_SCALE);
    return L.divIcon({ className: '', html: `<div class="veh map-veh">${vehicleSvg(m.vehicle, VEHICLE_SCALE)}</div>`, iconSize: [width, height], iconAnchor: [width / 2, height * 0.8] });
  }
  if (m.kind === 'driver' || m.kind === 'me') {
    return L.divIcon({ className: '', html: '<div class="map-me"></div>', iconSize: [22, 22], iconAnchor: [11, 11] });
  }
  return L.divIcon({
    className: '',
    html: `<div class="map-pin" style="--pin:${COLORS[m.kind] || '#111'}"><span>${m.label || ''}</span></div>`,
    iconSize: [30, 40],
    iconAnchor: [15, 38],
  });
}

/** The vehicle faces the way it travels: the drawing points right (east), so mirror it when going west. */
function face(obj, fromLng, toLng) {
  if (Math.abs(toLng - fromLng) < 0.00002) return; // north-south: keep the last direction
  obj?.getElement?.()?.querySelector('.map-veh')?.classList.toggle('west', toLng < fromLng);
}

function googleIcon(g, m) {
  if (hasVehicle(m.vehicle)) {
    const { width, height } = vehicleSize(m.vehicle, VEHICLE_SCALE);
    return {
      url: `data:image/svg+xml,${encodeURIComponent(vehicleSvg(m.vehicle, VEHICLE_SCALE))}`,
      scaledSize: new g.maps.Size(width, height), anchor: new g.maps.Point(width / 2, height * 0.8),
    };
  }
  return {
    path: g.maps.SymbolPath.CIRCLE,
    scale: m.kind === 'driver' || m.kind === 'me' ? 11 : 9,
    fillColor: COLORS[m.kind] || '#111',
    fillOpacity: 1,
    strokeColor: '#ffffff',
    strokeWeight: 3,
  };
}

/** One line on either map. */
function drawLine(provider, map, points, { color, width, opacity = 1, dashed }) {
  if (provider === 'google') {
    const toPath = (pts) => pts.map(([lat, lng]) => ({ lat, lng }));
    const dash = { icon: { path: 'M 0,-1 0,1', strokeOpacity: opacity, strokeColor: color, scale: 3 }, offset: '0', repeat: '14px' };
    const line = new window.google.maps.Polyline({
      map, path: toPath(points), strokeColor: color, strokeWeight: width, clickable: false, ...(dashed ? { strokeOpacity: 0, icons: [dash] } : { strokeOpacity: opacity }),
    });
    return { set: (pts) => line.setPath(toPath(pts)), remove: () => line.setMap(null) };
  }
  const line = L.polyline(points, { color, weight: width, opacity, dashArray: dashed ? '6 10' : undefined, interactive: false }).addTo(map);
  return { set: (pts) => line.setLatLngs(pts), remove: () => line.remove() };
}

export default function MapView({ center, markers = [], route = null, rider = null, onClick, onDragEnd, fitKey, centerKey, zoom = 14, className = '' }) {
  const el = useRef(null);
  const map = useRef(null);
  const objs = useRef(new Map());
  const provider = useRef(null);
  const lines = useRef(null); // { id, whole, ahead }
  const ride = useRef({ route: null, along: null, frame: 0 }); // where the rider is drawn right now
  const cbs = useRef({});
  cbs.current = { onClick, onDragEnd };
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(null);

  // Create the map once.
  useEffect(() => {
    let cancelled = false;
    const start = center || { lat: 20.5937, lng: 78.9629 };
    const startZoom = center ? zoom : 5;
    if (GKEY) {
      loadGoogle()
        .then((g) => {
          if (cancelled) return;
          provider.current = 'google';
          map.current = new g.maps.Map(el.current, {
            center: start, zoom: startZoom, disableDefaultUI: true, zoomControl: true, clickableIcons: false, gestureHandling: 'greedy',
            colorScheme: document.documentElement.dataset.theme === 'dark' ? 'DARK' : 'LIGHT',
          });
          map.current.addListener('click', (e) => cbs.current.onClick?.(e.latLng.lat(), e.latLng.lng()));
          setReady(true);
        })
        .catch((e) => setError(e.message));
    } else {
      provider.current = 'leaflet';
      const m = L.map(el.current, { zoomControl: true, attributionControl: true }).setView([start.lat, start.lng], startZoom);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors | Routes: OSRM',
      }).addTo(m);
      m.on('click', (e) => cbs.current.onClick?.(e.latlng.lat, e.latlng.lng));
      map.current = m;
      setReady(true);
      // Leaflet must recalculate its size whenever the container changes (layout, rotation, resize).
      setTimeout(() => m.invalidateSize(), 50);
    }
    const ro = new ResizeObserver(() => {
      if (provider.current === 'leaflet') map.current?.invalidateSize();
    });
    ro.observe(el.current);
    const objects = objs.current;
    const riding = ride.current;
    return () => {
      ro.disconnect();
      cancelled = true;
      if (provider.current === 'leaflet' && map.current) map.current.remove();
      objects.clear();
      cancelAnimationFrame(riding.frame);
      lines.current = null;
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The rider is moved by the road effect below, not straight to its new position.
  const onRoad = (m) => !!route && !!rider && rider.along != null && m.id === rider.id;

  // Sync markers.
  useEffect(() => {
    if (!ready || !map.current) return;
    const seen = new Set();
    for (const m of markers) {
      if (m.lat == null || m.lng == null) continue;
      const key = `${m.id}:${m.kind}`;
      seen.add(key);
      const pos = { lat: Number(m.lat), lng: Number(m.lng) };
      let obj = objs.current.get(key);
      if (provider.current === 'google') {
        const g = window.google;
        if (!obj) {
          obj = new g.maps.Marker({ map: map.current, position: pos, draggable: !!m.draggable, icon: googleIcon(g, m), label: m.label ? { text: m.label, color: '#fff', fontSize: '11px', fontWeight: '700' } : undefined });
          obj.addListener('dragend', (e) => cbs.current.onDragEnd?.(m.id, e.latLng.lat(), e.latLng.lng()));
          objs.current.set(key, obj);
        } else {
          if (!onRoad(m)) obj.setPosition(pos);
          obj.setDraggable(!!m.draggable);
        }
      } else {
        if (!obj) {
          obj = L.marker([pos.lat, pos.lng], { icon: leafletIcon(m), draggable: !!m.draggable, keyboard: false }).addTo(map.current);
          obj.on('dragend', (e) => {
            const ll = e.target.getLatLng();
            cbs.current.onDragEnd?.(m.id, ll.lat, ll.lng);
          });
          objs.current.set(key, obj);
        } else {
          if (!onRoad(m)) {
            face(obj, obj.getLatLng().lng, pos.lng);
            obj.setLatLng([pos.lat, pos.lng]);
          }
          if (m.draggable) obj.dragging?.enable();
          else obj.dragging?.disable();
        }
        obj.getElement()?.querySelector('.map-veh')?.classList.toggle('flashing', !!m.alert);
      }
    }
    for (const [key, obj] of objs.current) {
      if (!seen.has(key)) {
        if (provider.current === 'google') obj.setMap(null);
        else obj.remove();
        objs.current.delete(key);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, markers, !route, rider?.along == null]);

  // Draw the road: grey where the rider has been, red for what is ahead.
  const routeId = route ? `${route.id}:${route.points.length}` : null;
  useEffect(() => {
    if (!ready || !map.current || !route) return undefined;
    const dashed = route.approximate;
    const whole = drawLine(provider.current, map.current, route.points, { color: '#6B7280', width: 5, opacity: 0.55, dashed });
    const ahead = drawLine(provider.current, map.current, route.points, { color: '#E11D2E', width: 5, opacity: 0.9, dashed });
    lines.current = { whole, ahead };
    return () => {
      lines.current = null;
      if (!map.current) return; // the map itself is gone
      whole.remove();
      ahead.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, routeId]);

  // Glide the rider along the road from where it is drawn to its latest position.
  useEffect(() => {
    if (!ready || !route || rider?.along == null) return undefined;
    const r = ride.current;
    const to = rider.along;
    const marker = () => [...objs.current].find(([key]) => key.startsWith(`${rider.id}:`))?.[1];
    const place = (along) => {
      const { at, ahead } = splitRoute(route.points, along);
      const obj = marker();
      if (provider.current === 'google') obj?.setPosition({ lat: at[0], lng: at[1] });
      else obj?.setLatLng(at);
      // Look a little way ahead, so small bends do not flip it back and forth.
      const near = splitRoute(route.points, along + 0.06).at;
      face(obj, at[1], near[1]);
      lines.current?.ahead.set(ahead);
      r.along = along;
    };
    // New road, or moved backwards: go straight there. Otherwise animate.
    const from = r.route === routeId && r.along != null && to > r.along ? r.along : to;
    r.route = routeId;
    if (from === to || document.hidden) {
      place(to);
      return undefined;
    }
    // Wheels turn while it moves; they stop if no new position arrives for a moment.
    const el = marker()?.getElement?.()?.querySelector('.map-veh');
    el?.classList.add('driving');
    clearTimeout(r.parked);
    r.parked = setTimeout(() => el?.classList.remove('driving'), GLIDE_MS + 900);
    const start = performance.now();
    const step = (now) => {
      const f = Math.min(1, Math.max(0, now - start) / GLIDE_MS);
      place(from + (to - from) * f);
      if (f < 1) r.frame = requestAnimationFrame(step);
    };
    r.frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(r.frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, routeId, rider?.id, rider?.along]);

  // Re-centre on request.
  useEffect(() => {
    if (!ready || !map.current || !center) return;
    if (provider.current === 'google') {
      map.current.panTo(center);
      if (map.current.getZoom() < 12) map.current.setZoom(zoom);
    } else {
      map.current.setView([center.lat, center.lng], Math.max(map.current.getZoom(), zoom), { animate: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, centerKey]);

  // Fit all markers on request.
  useEffect(() => {
    if (!ready || !map.current || fitKey === undefined) return;
    const pts = markers.filter((m) => m.lat != null).map((m) => [Number(m.lat), Number(m.lng)]);
    if (route) pts.push(...route.points);
    if (pts.length === 0) return;
    if (pts.length === 1) {
      if (provider.current === 'google') map.current.panTo({ lat: pts[0][0], lng: pts[0][1] });
      else map.current.setView(pts[0], Math.max(map.current.getZoom(), 15), { animate: false });
      return;
    }
    if (provider.current === 'google') {
      const b = new window.google.maps.LatLngBounds();
      pts.forEach(([lat, lng]) => b.extend({ lat, lng }));
      map.current.fitBounds(b, 60);
    } else {
      map.current.fitBounds(pts, { padding: [50, 50], maxZoom: 16, animate: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, fitKey]);

  return (
    <div className={`map-wrap ${className}`}>
      <div ref={el} className="map" />
      {error && <div className="map-error">{error}. Check VITE_GOOGLE_MAPS_API_KEY.</div>}
      {!GKEY && <div className="map-provider">OpenStreetMap</div>}
    </div>
  );
}
