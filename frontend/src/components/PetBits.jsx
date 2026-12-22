import { API_URL } from '../lib/api';
import { PET } from '../lib/format';

/** The pet's photo, or its animal when there is none. */
export function PetPhoto({ pet, size = 48, src }) {
  const url = src || (pet.photo_url && `${API_URL}${pet.photo_url}`);
  return (
    <div className="avatar pet-photo" style={{ width: size, height: size, fontSize: size * 0.5 }} aria-hidden="true">
      {url ? <img src={url} alt="" /> : PET[pet.type]?.split(' ')[0]}
    </div>
  );
}

const age = (year) => {
  const n = new Date().getFullYear() - year;
  return n < 1 ? 'under 1 yr' : `about ${n} yr${n === 1 ? '' : 's'}`;
};

/** "Labrador · Male · about 4 yrs · 28 kg" */
export const petLine = (p) => [
  p.breed || PET[p.type]?.split(' ')[1], p.gender && (p.gender === 'male' ? 'Male' : 'Female'),
  p.birth_year && age(p.birth_year), p.weight_kg && `${p.weight_kg} kg`,
].filter(Boolean).join(' · ');

export const day = (s) => new Date(`${s}T00:00:00`).toLocaleDateString('en-IN', { dateStyle: 'medium' });

/** Health and handling notes, only the ones filled in. */
export function PetNotes({ p }) {
  const rows = [['Handling', p.handling_notes], ['Allergies', p.allergies], ['Conditions', p.medical_conditions], ['Last vaccinated', p.vaccinated_on && day(p.vaccinated_on)]].filter(([, v]) => v);
  if (!rows.length) return null;
  return <div className="kv">{rows.map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}</div>;
}

/** The saved pet's profile on an active trip. */
export function PetCard({ p }) {
  if (!p) return null;
  return (
    <div className="medical pet-card">
      <div className="pet-head">
        <PetPhoto pet={p} />
        <div className="grow"><b>{p.name}</b><div className="small">{petLine(p)}</div></div>
      </div>
      <PetNotes p={p} />
    </div>
  );
}
