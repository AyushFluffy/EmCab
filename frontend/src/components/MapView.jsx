import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

/**
 * One map component, two providers:
 *  - Google Maps JavaScript API when VITE_GOOGLE_MAPS_API_KEY is set
 *  - OpenStreetMap via Leaflet otherwise (no key needed)
 *
 * Props:
 *  center      {lat,lng} initial / re-centre point (re-centres when centerKey changes)
 *  markers     [{id, lat, lng, kind: 'pickup'|'drop'|'driver'|'me', label?, draggable?}]
 *  onClick     (lat, lng) => void
 *  onDragEnd   (id, lat, lng) => void
 *  fitKey      when this value changes, the map fits all markers
 */
const GKEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
const COLORS = { pickup: '#E11D2E', drop: '#2563EB', driver: '#0B0B0C', me: '#0B0B0C' };
const EMOJI = { driver: '🚑', me: '📍' };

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
  if (m.kind === 'driver' || m.kind === 'me') {
    return L.divIcon({ className: '', html: `<div class="map-vehicle">${m.emoji || EMOJI[m.kind]}</div>`, iconSize: [36, 36], iconAnchor: [18, 18] });
  }
  return L.divIcon({
    className: '',
    html: `<div class="map-pin" style="--pin:${COLORS[m.kind] || '#111'}"><span>${m.label || ''}</span></div>`,
    iconSize: [30, 40],
    iconAnchor: [15, 38],
  });
}

function googleIcon(g, m) {
  return {
    path: g.maps.SymbolPath.CIRCLE,
    scale: m.kind === 'driver' || m.kind === 'me' ? 11 : 9,
    fillColor: COLORS[m.kind] || '#111',
    fillOpacity: 1,
    strokeColor: '#ffffff',
    strokeWeight: 3,
  };
}

export default function MapView({ center, markers = [], onClick, onDragEnd, fitKey, centerKey, zoom = 14, className = '' }) {
  const el = useRef(null);
  const map = useRef(null);
  const objs = useRef(new Map());
  const provider = useRef(null);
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
        attribution: '&copy; OpenStreetMap contributors',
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
    return () => {
      ro.disconnect();
      cancelled = true;
      if (provider.current === 'leaflet' && map.current) map.current.remove();
      objects.clear();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
          obj.setPosition(pos);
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
          obj.setLatLng([pos.lat, pos.lng]);
          if (m.draggable) obj.dragging?.enable();
          else obj.dragging?.disable();
        }
      }
    }
    for (const [key, obj] of objs.current) {
      if (!seen.has(key)) {
        if (provider.current === 'google') obj.setMap(null);
        else obj.remove();
        objs.current.delete(key);
      }
    }
  }, [ready, markers]);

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
