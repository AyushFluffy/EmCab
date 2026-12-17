export const inr = (n) =>
  n === null || n === undefined || n === '' ? '—' : `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export const band = (c) => (Number(c.min_fare) === Number(c.max_fare) ? inr(c.min_fare) : `${inr(c.min_fare)} – ${inr(c.max_fare)}`);

export const dt = (s) => (s ? new Date(s).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

export const ago = (s) => {
  if (!s) return 'never';
  const sec = Math.round((Date.now() - new Date(s).getTime()) / 1000);
  if (sec < 5) return 'just now';
  if (sec < 60) return `${sec}s ago`;
  if (sec < 3600) return `${Math.round(sec / 60)} min ago`;
  return dt(s);
};

export const STATUS_LABEL = {
  searching: 'Finding driver',
  accepted: 'Driver on the way',
  arrived: 'Driver arrived',
  picked_up: 'Patient on board',
  completed: 'Completed',
  cancelled: 'Cancelled',
  no_driver: 'No driver found',
};

export const CATEGORY_ICON = { FIRST_AID_BIKE: '🏍️', MINI_VAN: '🚐', MID_SIZE: '🚑', FULL_SCALE: '🏥' };

export const coord = (p) => (p ? `${Number(p.lat).toFixed(5)}, ${Number(p.lng).toFixed(5)}` : '—');

export const directionsUrl = (to, from) =>
  `https://www.google.com/maps/dir/?api=1${from ? `&origin=${from.lat},${from.lng}` : ''}&destination=${to.lat},${to.lng}&travelmode=driving`;
