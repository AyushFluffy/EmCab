/** Medical card, emergency contact and blood donor fields, shared by sign-up and the profile page. */
const { HttpError, optStr } = require('../utils');

const PHONE_RE = /^\+?[0-9]{10,15}$/;
const BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

/** Which donor groups a patient of each group can receive. */
const CAN_RECEIVE_FROM = {
  'O-': ['O-'], 'O+': ['O+', 'O-'], 'A-': ['A-', 'O-'], 'A+': ['A+', 'A-', 'O+', 'O-'],
  'B-': ['B-', 'O-'], 'B+': ['B+', 'B-', 'O+', 'O-'], 'AB-': ['AB-', 'A-', 'B-', 'O-'], 'AB+': BLOOD,
};

const phoneOrNull = (v, label) => {
  const p = optStr(v, 20)?.replace(/[\s-]/g, '') || null;
  if (p && !PHONE_RE.test(p)) throw new HttpError(400, `Enter a valid ${label} (10-15 digits)`);
  return p;
};

const bloodGroup = (v) => {
  const g = optStr(v, 5)?.toUpperCase() || null;
  if (g && !BLOOD.includes(g)) throw new HttpError(400, 'Choose a blood group from the list');
  return g;
};

/** Validated optional fields; `ownPhone` is the person's own number. */
function medicalFields(b, ownPhone) {
  const blood = bloodGroup(b.blood_group);
  const contactName = optStr(b.emergency_contact_name, 120);
  const contactPhone = phoneOrNull(b.emergency_contact_phone, 'emergency contact number');
  if (!!contactName !== !!contactPhone) throw new HttpError(400, 'Give both a name and a number for the emergency contact');
  if (contactPhone && contactPhone === ownPhone) throw new HttpError(400, 'The emergency contact must be someone else');
  const donor = b.blood_donor === true || b.blood_donor === 1 || b.blood_donor === 'true';
  if (donor && !blood) throw new HttpError(400, 'Choose your blood group to sign up as a blood donor');
  return {
    blood_group: blood, allergies: optStr(b.allergies), medical_conditions: optStr(b.medical_conditions),
    emergency_contact_name: contactName, emergency_contact_phone: contactPhone, blood_donor: donor ? 1 : 0,
  };
}

module.exports = { BLOOD, CAN_RECEIVE_FROM, phoneOrNull, bloodGroup, medicalFields };
