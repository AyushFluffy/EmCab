import { Geolocation } from '@capacitor/geolocation';
import { isApp } from './native';

// The browser and the phone app report GPS the same way, except for their error codes.
const APP_ERRORS = { 'OS-PLUG-GLOC-0003': 1, 'OS-PLUG-GLOC-0008': 1, 'OS-PLUG-GLOC-0010': 3 };
const appError = (e) => ({ code: APP_ERRORS[e?.code] || 2 });

/** Where maps open before a place is chosen. */
export const BENGALURU = { lat: 12.9716, lng: 77.5946 };

export const hasGps = isApp || 'geolocation' in navigator;

/** One GPS fix. */
export async function getCurrentPosition() {
  if (!hasGps) throw new Error('This browser does not support GPS location. Use a manual pin instead.');
  const options = { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 };
  const { coords } = await (isApp
    ? Geolocation.getCurrentPosition(options).catch((e) => { throw appError(e); })
    : new Promise((ok, fail) => navigator.geolocation.getCurrentPosition(ok, fail, options))
  ).catch((e) => { throw new Error(geoErrorMessage(e)); });
  return { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy };
}

/** Follow the GPS position. Returns a function that stops it. */
export function watchPosition(onFix, onError) {
  const options = { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 };
  if (!isApp) {
    const id = navigator.geolocation.watchPosition(onFix, onError, options);
    return () => navigator.geolocation.clearWatch(id);
  }
  let stopped = false;
  const id = Geolocation.watchPosition({ ...options, interval: 3000, minimumUpdateInterval: 2000 }, (pos, e) => {
    if (stopped) return;
    if (pos) onFix(pos);
    else onError(appError(e));
  });
  id.catch((e) => !stopped && onError(appError(e)));
  return () => {
    stopped = true;
    id.then((x) => Geolocation.clearWatch({ id: x })).catch(() => {});
  };
}

/** Straight-line distance in km. */
export function kmBetween(a, b) {
  const r = (x) => (Number(x) * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export function geoErrorMessage(e, forDriver = false) {
  const alt = forDriver ? 'Drivers must share live GPS to receive bookings.' : 'Try again or drop a pin manually.';
  if (e?.code === 1) return `Location permission denied. ${isApp ? 'Allow location for EmCab in your phone’s settings.' : 'Allow location access in your browser.'} ${alt}`;
  if (e?.code === 2) return `Your position is unavailable right now. ${alt}`;
  if (e?.code === 3) return `Getting your GPS position timed out. ${alt}`;
  return e?.message || 'Could not get your location.';
}
