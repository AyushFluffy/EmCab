import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, get, post, put } from '../lib/api';
import { useAuth } from '../lib/auth';
import { PET } from '../lib/format';
import { toSmallJpeg } from '../lib/photo';
import { PetNotes, PetPhoto, petLine } from '../components/PetBits';

const BLANK = { type: '', name: '', breed: '', gender: '', birth_year: '', weight_kg: '', vaccinated_on: '', allergies: '', medical_conditions: '', handling_notes: '' };
const YEAR = new Date().getFullYear();
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const vaccineDue = (p) => p.vaccinated_on && Date.now() - new Date(p.vaccinated_on) > 365 * 86400000;

/** Add or edit one pet. */
function PetForm({ pet, onDone, onCancel }) {
  const [form, setForm] = useState(() => Object.fromEntries(Object.keys(BLANK).map((k) => [k, pet?.[k] ?? ''])));
  const [saved, setSaved] = useState(pet || null); // set once stored, so trying again never adds it twice
  const [photo, setPhoto] = useState(null); // newly chosen photo
  const [removed, setRemoved] = useState(false);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const hasPhoto = photo || (saved?.photo_url && !removed);

  const choose = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      setErr(null);
      setPhoto(await toSmallJpeg(f));
    } catch (e2) {
      setErr(e2.message);
    }
  };

  const save = async (e) => {
    e.preventDefault();
    if (!form.type) return setErr('Choose dog, cat or other');
    setBusy(true);
    setErr(null);
    try {
      const { pet: p } = saved ? await put(`/pets/${saved.id}`, form) : await post('/pets', form);
      setSaved(p);
      if (photo) await put(`/pets/${p.id}/photo`, { image: photo });
      else if (removed && p.photo_url) await api(`/pets/${p.id}/photo`, { method: 'DELETE' });
      onDone();
    } catch (e2) {
      setErr(e2.message);
      setBusy(false);
    }
    return undefined;
  };

  return (
    <form className="card pet-form" onSubmit={save}>
      <h2>{pet ? `Edit ${pet.name}` : 'Add a pet'}</h2>
      <p className="muted small">Only the kind of pet and the name are needed. The rest helps your driver.</p>
      <div className="signup-photo">
        <PetPhoto pet={{ type: form.type || 'other', photo_url: removed ? null : saved?.photo_url }} src={photo} size={72} />
        <label className="btn btn-sm btn-ghost">{hasPhoto ? 'Change photo' : 'Add a photo'}<input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={choose} /></label>
        {hasPhoto && <button type="button" className="btn-link small" onClick={() => { setPhoto(null); setRemoved(true); }}>Remove</button>}
      </div>
      <div className="segmented three" role="group" aria-label="What kind of pet?">
        {Object.entries(PET).map(([k, name]) => (
          <button type="button" key={k} className={form.type === k ? 'on' : ''} aria-pressed={form.type === k} onClick={() => setForm((f) => ({ ...f, type: k }))}>{name}</button>
        ))}
      </div>
      <div className="row2">
        <label>Name<input value={form.name} onChange={set('name')} maxLength={60} required /></label>
        <label>Breed<input value={form.breed} onChange={set('breed')} maxLength={60} placeholder="e.g. Labrador, Indie" /></label>
      </div>
      <div className="row2">
        <label>Gender
          <select value={form.gender} onChange={set('gender')}><option value="">Not set</option><option value="male">Male</option><option value="female">Female</option></select>
        </label>
        <label>Birth year<input type="number" inputMode="numeric" min={YEAR - 40} max={YEAR} value={form.birth_year} onChange={set('birth_year')} placeholder={`e.g. ${YEAR - 4}`} /></label>
      </div>
      <div className="row2">
        <label>Weight in kg<input type="number" inputMode="decimal" min="0.1" max="150" step="0.1" value={form.weight_kg} onChange={set('weight_kg')} /></label>
        <label>Last yearly vaccination<input type="date" max={today()} value={form.vaccinated_on} onChange={set('vaccinated_on')} /></label>
      </div>
      <label>Handling notes<input value={form.handling_notes} onChange={set('handling_notes')} maxLength={255} placeholder="e.g. Nervous with strangers, needs a muzzle" /></label>
      <label>Allergies<input value={form.allergies} onChange={set('allergies')} maxLength={255} /></label>
      <label>Health conditions<input value={form.medical_conditions} onChange={set('medical_conditions')} maxLength={255} placeholder="e.g. Epilepsy, on daily medicine" /></label>
      <p className="muted small">Your driver sees this profile only during a trip you book for this pet.</p>
      {err && <div className="alert alert-error">{err}</div>}
      <div className="btn-row">
        <button className="btn btn-dark" disabled={busy}>{busy ? 'Saving…' : 'Save pet'}</button>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={saved && !pet ? onDone : onCancel}>Cancel</button>
      </div>
    </form>
  );
}

export default function Pets() {
  const nav = useNavigate();
  const { user } = useAuth();
  const [pets, setPets] = useState(null);
  const [editing, setEditing] = useState(null); // pet id, or 'new'
  const [err, setErr] = useState(null);
  const load = () => get('/pets').then((d) => { setPets(d.pets); setErr(null); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);

  const done = () => { setEditing(null); load(); };
  const remove = async (p) => {
    if (!window.confirm(`Delete ${p.name}'s profile? Past trips stay in your history.`)) return;
    try {
      await api(`/pets/${p.id}`, { method: 'DELETE' });
      load();
    } catch (e) {
      setErr(e.message);
    }
  };

  return (
    <div className="page">
      <div className="section-head pets-head">
        <h1>🐾 My pets</h1>
        {pets?.length > 0 && !editing && <button className="btn btn-dark btn-sm" onClick={() => setEditing('new')}>Add a pet</button>}
      </div>
      {err && <div className="alert alert-error">{err}</div>}
      {!pets && !err && <div className="spinner" />}
      {editing === 'new' && <PetForm onDone={done} onCancel={() => setEditing(null)} />}
      {pets?.length === 0 && !editing && (
        <div className="empty">
          <p>Save your dog or cat once, then pick them when you book. The driver sees their size, health and how to handle them.</p>
          <button className="btn btn-red" onClick={() => setEditing('new')}>Add your first pet</button>
        </div>
      )}
      <div className="pets">
        {pets?.map((p) => (editing === p.id ? <PetForm key={p.id} pet={p} onDone={done} onCancel={() => setEditing(null)} /> : (
          <div key={p.id} className="card pet-item">
            <div className="pet-head">
              <PetPhoto pet={p} size={72} />
              <div className="grow">
                <h2>{p.name}</h2>
                <div className="muted small">{petLine(p)}</div>
                {vaccineDue(p) && <span className="chip chip-searching">💉 Yearly vaccination due</span>}
              </div>
            </div>
            <PetNotes p={p} />
            <div className="btn-row">
              {user.active_role === 'citizen' && <button className="btn btn-red btn-sm" onClick={() => nav('/book', { state: { pets: true, petId: p.id } })}>Book a ride</button>}
              <button className="btn btn-ghost btn-sm" disabled={!!editing} onClick={() => setEditing(p.id)}>Edit</button>
              <button className="btn-link small" onClick={() => remove(p)}>Delete</button>
            </div>
          </div>
        )))}
      </div>
      <p className="muted small"><Link to="/profile">Back to profile</Link></p>
    </div>
  );
}
