/**
 * Side-view drawings of the services, all to one scale so their sizes compare honestly:
 * motorbike < mini van < mid-size ambulance < full-scale ambulance, plus the pet auto-rickshaw and
 * pet van. Every one faces right.
 * They are plain SVG text because the map needs HTML strings; <Vehicle> uses the same text.
 * Movement (wheels, warning lights) lives in styles.css, under .veh.driving and .veh.flashing.
 */
const LINE = '#1f2937';
const RED = '#e11d2e';
const GLASS = '#9bd3f5';

const wheel = (x, y, r) => `<g transform="translate(${x} ${y})"><circle r="${r}" fill="#1f2937" stroke="#9ca3af" stroke-width="1"/><g class="veh-wheel"><circle r="${r * 0.55}" fill="#e5e7eb"/><path d="M${-r * 0.55} 0H${r * 0.55}M0 ${-r * 0.55}V${r * 0.55}" stroke="#6b7280" stroke-width="1.3"/></g></g>`;
const cross = (x, y, s, color = RED) => `<path d="M${x - s / 6} ${y - s / 2}h${s / 3}v${s / 3}h${s / 3}v${s / 3}h${-s / 3}v${s / 3}h${-s / 3}v${-s / 3}h${-s / 3}v${-s / 3}h${s / 3}z" fill="${color}"/>`;
const lights = (x, y, w = 5, h = 3.5) => `<rect class="veh-light a" x="${x}" y="${y}" width="${w}" height="${h}" rx="1.2" fill="#ef4444"/><rect class="veh-light b" x="${x + w}" y="${y}" width="${w}" height="${h}" rx="1.2" fill="#3b82f6"/>`;
const body = (d, fill = '#fff') => `<path d="${d}" fill="${fill}" stroke="${LINE}" stroke-width="1.5" stroke-linejoin="round"/>`;
const paw = (x, y, s, color = '#0f766e') => `<g transform="translate(${x} ${y}) scale(${s / 10})" fill="${color}"><path d="M0 -.6C2 -.6 3.6 1.4 3.4 3C3.2 4.6 1.4 4.2 0 4.2S-3.2 4.6 -3.4 3C-3.6 1.4 -2 -.6 0 -.6Z"/><ellipse cx="-3.9" cy="-1" rx="1.1" ry="1.6"/><ellipse cx="-1.5" cy="-3.2" rx="1.1" ry="1.7"/><ellipse cx="1.5" cy="-3.2" rx="1.1" ry="1.7"/><ellipse cx="3.9" cy="-1" rx="1.1" ry="1.6"/></g>`;
const dog = (x, y) => `<g transform="translate(${x} ${y})" stroke="${LINE}" stroke-width=".8" stroke-linejoin="round"><path d="M-4 9V1Q-4 -4 1 -4Q4 -4 5 -1L8.5 .4Q9 3 6 3.4L4 3.8V9Z" fill="#d6a067"/><path d="M-3.6 -2.4Q-6.4 -1 -5.6 4Q-3.4 5 -2.4 2L-1.4 -2.8Z" fill="#8a5a2b"/><circle cx="2.6" cy="-1" r=".8" fill="${LINE}" stroke="none"/><circle cx="8" cy=".9" r=".9" fill="${LINE}" stroke="none"/></g>`;

const DRAW = {
  // Motorbike with a rider and a first-aid box on the back.
  FIRST_AID_BIKE: {
    w: 62, h: 46, art: `
      <path d="M12 36L24 26M50 36L41 15" stroke="#6b7280" stroke-width="3" stroke-linecap="round"/>
      ${wheel(12, 36, 9)}${wheel(50, 36, 9)}
      <path d="M22 25H38L41 31L36 38H24L20 31Z" fill="#374151" stroke="#9ca3af" stroke-width="1"/>
      <path d="M24 38H9" stroke="#9ca3af" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M15 23H28L32 19Q39 17 43 21L41 27H22Z" fill="${RED}" stroke="${LINE}" stroke-width="1.2" stroke-linejoin="round"/>
      <path d="M41 16L36.5 12.5M42 18L47 20" stroke="#6b7280" stroke-width="2.4" stroke-linecap="round"/><circle cx="47" cy="20.5" r="2.4" fill="#fde68a" stroke="${LINE}"/>
      <rect x="2.5" y="8.5" width="15" height="13.5" rx="2" fill="#fff" stroke="${LINE}" stroke-width="1.5"/>${cross(10, 15.2, 9)}
      ${lights(6, 4.6, 4, 3.2)}
      <path d="M25 22L33 27L30 36H35" fill="none" stroke="#1e3a8a" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M25 21L29.5 11.5" stroke="#f97316" stroke-width="7.4" stroke-linecap="round"/>
      <path d="M30 12.5L34 17L38 14" fill="none" stroke="#fb923c" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M26.3 8A5.4 5.4 0 0 1 37 5.5L36.8 10Q32 11.5 27.5 10.5Z" fill="${RED}" stroke="${LINE}" stroke-width="1.2" stroke-linejoin="round"/><path d="M32.5 4.8H36.9V8H32.8Z" fill="${GLASS}" stroke="${LINE}" stroke-width=".7"/>`,
  },
  // Small one-box van.
  MINI_VAN: {
    w: 78, h: 44, art: `
      ${lights(27, 3.6)}
      ${body('M4 36V13Q4 7 10 7H46Q51 7 54 10.5L64 21L70 23Q74 24 74 29V36Z')}
      <path d="M47 11H49.5Q51 11 52.3 12.4L60 21H47Z" fill="${GLASS}" stroke="${LINE}"/><rect x="34" y="11" width="10" height="9" rx="1.2" fill="${GLASS}" stroke="${LINE}"/>
      <path d="M4.8 26H73.4V30H4.8Z" fill="${RED}"/><path d="M45.5 10V35" stroke="${LINE}" stroke-width=".9"/>
      ${cross(18, 17, 11)}<rect x="71" y="26" width="3" height="4" rx="1" fill="#fde68a"/>
      ${wheel(19, 36, 7)}${wheel(60, 36, 7)}`,
  },
  // Box ambulance: raised patient cabin behind a van cab.
  MID_SIZE: {
    w: 100, h: 52, art: `
      ${lights(50, 3.6, 6)}${lights(6, 3.6, 4)}
      ${body('M64 43V17H77Q80 17 82 19.5L89 28L94 30Q97 31 97 35V43Z')}
      ${body('M3 43V10Q3 7 6 7H63Q66 7 66 10V43Z')}
      <path d="M69 20.5H76Q78 20.5 79.3 22L84.5 28.5H69Z" fill="${GLASS}" stroke="${LINE}"/>
      <rect x="44" y="13" width="15" height="9" rx="1.2" fill="${GLASS}" stroke="${LINE}"/>
      <path d="M3.8 29H96V33.5H3.8Z" fill="${RED}"/><path d="M3.8 35H96.3V36.6H3.8Z" fill="#f59e0b"/><path d="M41 11V42" stroke="${LINE}" stroke-width=".9"/>
      ${cross(21, 18, 14)}<rect x="94" y="33" width="3" height="4" rx="1" fill="#fde68a"/>
      ${wheel(20, 43, 8)}${wheel(80, 43, 8)}`,
  },
  // ICU on wheels: truck cab, tall cabin, twin rear wheels, heartbeat line.
  FULL_SCALE: {
    w: 130, h: 62, art: `
      ${lights(66, 3.6, 8)}${lights(6, 3.6, 6)}
      ${body('M88 52V18H103Q107 18 109 21L117 32L122 34Q126 35.5 126 40V52Z', '#fff')}
      ${body('M3 52V10Q3 7 6 7H87Q90 7 90 10V52Z')}
      <path d="M94 22H102.5Q105 22 106.5 24L112.5 32.5H94Z" fill="${GLASS}" stroke="${LINE}"/>
      <rect x="62" y="13" width="11" height="10" rx="1.2" fill="${GLASS}" stroke="${LINE}"/><rect x="75" y="13" width="11" height="10" rx="1.2" fill="${GLASS}" stroke="${LINE}"/>
      <path d="M3.8 33H124.6V40H3.8Z" fill="${RED}"/><path d="M3.8 42H125.3V44.5H3.8Z" fill="#1d4ed8"/><path d="M58 11V51" stroke="${LINE}" stroke-width=".9"/>
      <path class="veh-pulse" d="M8 36.5H36L39 34L42 39L45 34.5L47 36.5H84" fill="none" stroke="#fff" stroke-width="1.5"/>
      ${cross(29, 20.5, 18)}<rect x="122.5" y="38" width="3.5" height="5" rx="1" fill="#fde68a"/>
      ${wheel(20, 52, 9)}${wheel(40, 52, 9)}${wheel(107, 52, 9)}`,
  },
  // Bengaluru auto-rickshaw, green and yellow, with a dog looking out. No warning lights.
  PET_AUTO: {
    w: 70, h: 48, art: `
      <path d="M8 12H50L57 28H8Z" fill="#334155"/>
      ${dog(20, 21)}
      <path d="M41 32V21Q41 17.5 44.5 17.5T48 21V32Z" fill="#a16207" stroke="${LINE}"/><circle cx="44.5" cy="13.8" r="3.2" fill="#c98a5a" stroke="${LINE}"/><path d="M46 22L54 25" stroke="#c98a5a" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M51 11L58.5 27H54L47 11Z" fill="${GLASS}" stroke="${LINE}"/>
      ${body('M4 13Q4 4 13 4H43Q50 4 52.5 11.5H9V28H4Z', '#facc15')}
      <path d="M33 11.5V30" stroke="${LINE}" stroke-width="1.8"/>
      ${body('M4 39V26H33V33H47L53 26H59Q65 28.5 66 39Z', '#15803d')}
      ${paw(24.5, 32.4, 8, '#fff')}<circle cx="62.6" cy="31.5" r="2" fill="#fde68a" stroke="${LINE}" stroke-width=".8"/>
      ${wheel(16, 40, 7)}${wheel(57, 40, 7)}`,
  },
  // Pet ambulance: a van with a paw print and a dog at the window.
  PET_AMBULANCE: {
    w: 86, h: 48, art: `
      ${lights(29, 3.6)}
      ${body('M4 40V13Q4 7 10 7H52Q57 7 60 10.5L71 23L78 25Q82 26 82 31V40Z')}
      <path d="M53 11H55.5Q57 11 58.3 12.4L67 23H53Z" fill="${GLASS}" stroke="${LINE}"/>
      <rect x="31" y="11" width="18" height="13" rx="1.5" fill="${GLASS}" stroke="${LINE}"/>${dog(38.5, 16)}<path d="M31 24H49" stroke="${LINE}" stroke-width="1.5"/>
      <path d="M4.8 29H81.6V33.5H4.8Z" fill="#0d9488"/><path d="M51.5 10V39" stroke="${LINE}" stroke-width=".9"/>
      ${paw(17.5, 18, 15)}<rect x="79" y="28" width="3" height="4" rx="1" fill="#fde68a"/>
      ${wheel(20, 40, 7.4)}${wheel(67, 40, 7.4)}`,
  },
};

export const hasVehicle = (code) => code in DRAW;

/** Size in pixels at a scale; they keep their proportions at any one scale. */
export function vehicleSize(code, scale) {
  const v = DRAW[code] || DRAW.MID_SIZE;
  return { width: Math.round(v.w * scale), height: Math.round(v.h * scale) };
}

export function vehicleSvg(code, scale = 0.62) {
  const v = DRAW[code] || DRAW.MID_SIZE;
  const { width, height } = vehicleSize(code, scale);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${v.w} ${v.h}" width="${width}" height="${height}" aria-hidden="true">${v.art}</svg>`;
}
