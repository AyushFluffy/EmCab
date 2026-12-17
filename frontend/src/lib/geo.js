/** Promise wrapper over the browser Geolocation API (one fix). */
export function getCurrentPosition() {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('This browser does not support GPS location. Use a manual pin instead.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => reject(new Error(geoErrorMessage(e))),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 }
    );
  });
}

/** Straight-line distance in km. */
export function kmBetween(a, b) {
  const r = (x) => (Number(x) * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export function geoErrorMessage(e, forDriver = false) {
  const alt = forDriver ? 'Drivers must share live GPS to receive bookings.' : 'Try again or drop a pin manually.';
  if (e?.code === 1) return `Location permission denied. Allow location access in your browser. ${alt}`;
  if (e?.code === 2) return `Your position is unavailable right now. ${alt}`;
  if (e?.code === 3) return `Getting your GPS position timed out. ${alt}`;
  return e?.message || 'Could not get your location.';
}
