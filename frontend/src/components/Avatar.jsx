import { API_URL } from '../lib/api';

/** Profile photo, or the person's initials when there is none. */
export default function Avatar({ url, name, size = 48 }) {
  const initials = (name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return (
    <div className="avatar" style={{ width: size, height: size, fontSize: size * 0.38 }} aria-hidden="true">
      {url ? <img src={`${API_URL}${url}`} alt="" /> : initials}
    </div>
  );
}
