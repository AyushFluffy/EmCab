import { kmBetween } from './geo';

const km = (a, b) => kmBetween({ lat: a[0], lng: a[1] }, { lat: b[0], lng: b[1] });

/** Split a road line ([[lat, lng], …]) at `along` km: the point there and the part still ahead. */
export function splitRoute(points, along) {
  let left = Math.max(0, along);
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const len = km(a, b);
    if (left <= len) {
      const f = len ? left / len : 1;
      const at = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
      return { at, ahead: [at, ...points.slice(i)] };
    }
    left -= len;
  }
  const end = points[points.length - 1];
  return { at: end, ahead: [end] };
}
