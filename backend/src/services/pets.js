const { query, one } = require('../config/db');
const { HttpError, optStr } = require('../utils');
const { avatarUrl } = require('../middleware/auth');

const PET_TYPES = ['dog', 'cat', 'other'];
const COLS = `id, type, name, breed, gender, birth_year, weight_kg, DATE_FORMAT(vaccinated_on, '%Y-%m-%d') AS vaccinated_on,
  allergies, medical_conditions, handling_notes, photo_key`;

function view(p) {
  if (!p) return null;
  const { photo_key: key, ...rest } = p;
  return { ...rest, weight_kg: p.weight_kg == null ? null : Number(p.weight_kg), photo_url: avatarUrl(key) };
}

const petsOf = async (ownerId) => (await query(`SELECT ${COLS} FROM pets WHERE owner_id = ? ORDER BY name, id`, [ownerId])).map(view);

/** One pet, only if it belongs to this person. */
async function ownPet(id, ownerId) {
  const p = view(await one(`SELECT ${COLS} FROM pets WHERE id = ? AND owner_id = ?`, [Number(id) || 0, ownerId]));
  if (!p) throw new HttpError(404, 'Pet not found');
  return p;
}

/** The pet on a trip, for the driver. */
const petById = async (id) => view(await one(`SELECT ${COLS} FROM pets WHERE id = ?`, [id]));

const empty = (v) => v === undefined || v === null || String(v).trim() === '';

/** Check the form and return the columns to save. */
function petFields(b) {
  const name = optStr(b.name, 60);
  if (!name) throw new HttpError(400, "Enter your pet's name");
  if (!PET_TYPES.includes(b.type)) throw new HttpError(400, 'Choose your pet: dog, cat or other');
  const gender = empty(b.gender) ? null : b.gender;
  if (gender && !['male', 'female'].includes(gender)) throw new HttpError(400, 'Choose male or female');
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10); // India time
  const year = Number(today.slice(0, 4));
  const born = empty(b.birth_year) ? null : Number(b.birth_year);
  if (born !== null && (!Number.isInteger(born) || born < year - 40 || born > year)) throw new HttpError(400, `Birth year must be between ${year - 40} and ${year}`);
  const weight = empty(b.weight_kg) ? null : Number(b.weight_kg);
  if (weight !== null && !(weight >= 0.1 && weight <= 150)) throw new HttpError(400, 'Weight must be between 0.1 and 150 kg');
  const vaccinated = empty(b.vaccinated_on) ? null : String(b.vaccinated_on);
  if (vaccinated !== null) {
    const d = new Date(`${vaccinated}T00:00:00Z`);
    const real = /^\d{4}-\d{2}-\d{2}$/.test(vaccinated) && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === vaccinated;
    if (!real || vaccinated > today || vaccinated < `${year - 40}`) throw new HttpError(400, 'Enter a real vaccination date that is not in the future');
  }
  return {
    type: b.type, name, breed: optStr(b.breed, 60), gender, birth_year: born, weight_kg: weight, vaccinated_on: vaccinated,
    allergies: optStr(b.allergies), medical_conditions: optStr(b.medical_conditions), handling_notes: optStr(b.handling_notes),
  };
}

module.exports = { PET_TYPES, petsOf, ownPet, petById, petFields };
