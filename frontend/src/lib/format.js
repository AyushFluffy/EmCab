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

/** When to pick each service, in plain words. */
export const BEST_FOR = {
  FIRST_AID_BIKE: 'Minor injury. Treated on the spot, no hospital ride.',
  MINI_VAN: 'Stable patient who needs a ride to hospital.',
  MID_SIZE: 'Needs oxygen, a stretcher or a paramedic.',
  FULL_SCALE: 'Critical patient. An ICU on wheels.',
  PET_AUTO: 'Vaccination, check-up or a mildly sick pet.',
  PET_AMBULANCE: 'Hurt or very sick pet. Has oxygen and a stretcher.',
};

/** Pet services carry dogs and cats to a vet, so their screens say "pet" and "vet clinic". */
export const isPet = (code) => !!code?.startsWith('PET_');
export const PET = { dog: '🐶 Dog', cat: '🐱 Cat', other: '🐾 Other' };
export const petLabel = (b) => (b.pet_type ? `${PET[b.pet_type]}${b.pet_name ? ` · ${b.pet_name}` : ''}` : null);
export const wordsFor = (code) => (isPet(code) ? { who: 'pet', Who: 'Pet', place: 'vet clinic' } : { who: 'patient', Who: 'Patient', place: 'hospital' });

export const coord = (p) => (p ? `${Number(p.lat).toFixed(5)}, ${Number(p.lng).toFixed(5)}` : '—');

export const directionsUrl = (to, from) =>
  `https://www.google.com/maps/dir/?api=1${from ? `&origin=${from.lat},${from.lng}` : ''}&destination=${to.lat},${to.lng}&travelmode=driving`;
