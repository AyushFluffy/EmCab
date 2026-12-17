export const BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export const emptyMedical = (u = {}) => ({
  blood_group: u.blood_group || '', allergies: u.allergies || '', medical_conditions: u.medical_conditions || '',
  emergency_contact_name: u.emergency_contact_name || '', emergency_contact_phone: u.emergency_contact_phone || '',
  blood_donor: !!u.blood_donor,
});

/** Medical card, emergency contact and blood donor opt-in: on sign-up and on the profile page. */
export default function MedicalFields({ form, set }) {
  const on = (k) => (e) => set(k, e.target.type === 'checkbox' ? e.target.checked : e.target.value);
  return (
    <div className="medical-fields">
      <h3>🩺 Medical card</h3>
      <p className="muted small">Optional. Your ambulance crew sees this only while a trip is active, so they can prepare.</p>
      <div className="row2">
        <label>Blood group
          <select value={form.blood_group} onChange={on('blood_group')}>
            <option value="">Not set</option>
            {BLOOD.map((g) => <option key={g}>{g}</option>)}
          </select>
        </label>
        <label>Allergies<input value={form.allergies} onChange={on('allergies')} placeholder="e.g. Penicillin" maxLength={255} /></label>
      </div>
      <label>Medical conditions<input value={form.medical_conditions} onChange={on('medical_conditions')} placeholder="e.g. Diabetes, asthma" maxLength={255} /></label>

      <h3>📞 Emergency contact</h3>
      <p className="muted small">Optional. Shown with a call button during SOS and active trips, and to your crew.</p>
      <div className="row2">
        <label>Name<input value={form.emergency_contact_name} onChange={on('emergency_contact_name')} maxLength={120} placeholder="e.g. Priya (sister)" /></label>
        <label>Phone<input type="tel" value={form.emergency_contact_phone} onChange={on('emergency_contact_phone')} /></label>
      </div>

      <h3>🩸 Blood donation</h3>
      <label className="check">
        <input type="checkbox" checked={form.blood_donor} onChange={on('blood_donor')} />
        <span>Yes, alert me if someone nearby needs my blood group in an emergency
          <span className="muted small block">You choose each time whether to help. Your name and number are shared only when you tap "I can donate". The hospital checks whether you can give blood.</span>
        </span>
      </label>
      {form.blood_donor && !form.blood_group && <div className="alert alert-error small">Choose your blood group above to sign up as a donor.</div>}
    </div>
  );
}
