/**
 * Library of SIMULATED medical cases for demo mode. Severity follows the vehicle:
 *   First-Aid Bike / Mini Van → minor injuries, Mid-Size → serious, Full-Scale → critical.
 * Invented examples for a prototype, not medical guidance.
 *
 * match: words in the patient's own notes that select this case.
 */
const c = (title, match, ages, place, situation, vitals, equipment, steps, outcome, extra = {}) => ({
  title, match, ages, place, situation, vitals, equipment, steps, outcome, ...extra,
});

const CASES = {
  FIRST_AID_BIKE: [
    c('Kitchen knife cut', /cut|knife|bleed/i, [20, 60], 'Apartment, 2nd floor', 'Cut on the left palm while chopping vegetables. Light bleeding, fingers move normally.',
      { pulse: 86, bp: '124/80', spo2: 99 }, ['Sterile gauze', 'Antiseptic', 'Bandage'],
      ['Wore gloves and checked finger movement', 'Pressed on the wound until bleeding stopped', 'Cleaned and dressed the cut'],
      'Bleeding stopped and wound dressed. Advised to keep it dry and check tetanus status.'),
    c('Fall with grazed knee', /fall|fell|graze|scrape|knee/i, [8, 35], 'Park entrance', 'Slipped while jogging. Grazed knee and elbow, able to stand and walk.',
      { pulse: 92, bp: '118/76', spo2: 99 }, ['Saline', 'Antiseptic', 'Dressing pads'],
      ['Checked the joints for swelling and movement', 'Washed grit out with saline', 'Covered the grazes with clean dressings'],
      'Walking comfortably. No sign of a fracture.'),
    c('Minor burn from hot oil', /burn|scald|hot (oil|water)/i, [22, 55], 'Roadside food stall', 'Hot oil splashed on the forearm. Small red area, no open blisters.',
      { pulse: 96, bp: '130/84', spo2: 98 }, ['Cool water', 'Burn dressing'],
      ['Cooled the burn under running water', 'Removed the watch near the burn', 'Applied a loose sterile dressing'],
      'Pain reduced. Small surface burn only. Advised not to break any blisters.'),
    c('Heat exhaustion', /heat|dizz|dehydrat|sun/i, [18, 65], 'Bus stop', 'Felt dizzy after standing in the sun for an hour. Awake and answering clearly.',
      { pulse: 104, bp: '108/70', spo2: 98, temp: '37.9 °C' }, ['Cool packs', 'Oral rehydration salts'],
      ['Moved to shade and loosened clothing', 'Applied cool packs', 'Gave oral rehydration in small sips', 'Re-checked pulse and blood pressure'],
      'Dizziness settled after rest and fluids. Pulse back to normal.'),
    c('Twisted ankle', /ankle|twist|sprain/i, [15, 50], 'Office staircase', 'Missed a step and twisted the right ankle. Mild swelling, can take some weight.',
      { pulse: 84, bp: '122/78', spo2: 99 }, ['Cold pack', 'Crepe bandage'],
      ['Checked for deformity and foot sensation', 'Applied a cold pack', 'Wrapped the ankle and raised the leg'],
      'Likely sprain. Pain controlled. Advised rest and an X-ray if it gets worse.'),
  ],
  MINI_VAN: [
    c('Suspected wrist fracture', /wrist|arm|fracture|broken/i, [12, 70], 'School playground', 'Fell on an outstretched hand. Wrist swollen and painful, fingers warm and moving.',
      { pulse: 94, bp: '126/82', spo2: 99 }, ['Splint', 'Arm sling', 'Cold pack'],
      ['Splinted the wrist in the position found', 'Supported the arm in a sling', 'Checked finger colour and feeling on the way'],
      'Stable. Handed over for X-ray and orthopaedic review.'),
    c('Deep cut needing stitches', /cut|glass|stitch|bleed/i, [18, 60], 'Hardware shop', 'Broken glass cut the forearm. Bleeding is controlled with pressure but the wound is open.',
      { pulse: 98, bp: '120/78', spo2: 98 }, ['Pressure bandage', 'Sterile gauze'],
      ['Applied a pressure bandage', 'Raised the arm above heart level', 'Watched for renewed bleeding on the way'],
      'Bleeding controlled. Handed over for cleaning and stitches.'),
    c('Low-speed scooter fall', /scooter|bike|skid|accident/i, [18, 45], 'Service road near the signal', 'Skidded at low speed wearing a helmet. Bruised shoulder and grazes, never lost consciousness.',
      { pulse: 96, bp: '128/82', spo2: 98 }, ['Dressings', 'Arm sling', 'Cold pack'],
      ['Checked head, neck and spine for pain', 'Dressed the grazes', 'Rested the shoulder in a sling'],
      'Alert the whole way. Handed over for a shoulder X-ray.'),
    c('Back strain, unable to walk', /back|strain|lift/i, [30, 65], 'Warehouse loading bay', 'Sharp lower back pain after lifting a box. Legs move and feel normal.',
      { pulse: 88, bp: '134/86', spo2: 98 }, ['Stretcher', 'Support pillows'],
      ['Checked leg strength and feeling', 'Moved onto the stretcher keeping the back straight', 'Supported the knees to ease the pain'],
      'Comfortable when lying flat. Handed over for pain relief and review.'),
    c('Fever with dehydration', /fever|vomit|dehydrat|weak/i, [16, 70], 'Residential colony, Block C', 'High fever and vomiting since last night. Weak but awake and talking.',
      { pulse: 108, bp: '106/68', spo2: 97, temp: '39.1 °C' }, ['Thermometer', 'Oral rehydration salts'],
      ['Recorded temperature and vital signs', 'Gave small sips of rehydration fluid', 'Kept the patient cool on the way'],
      'Temperature came down slightly. Handed over for fluids and blood tests.'),
  ],
  MID_SIZE: [
    c('Motorcycle crash with leg fracture', /accident|crash|leg|motor|fracture/i, [19, 50], 'Main road junction', 'Motorcycle hit a divider. Thigh is swollen and bent, severe pain, awake.',
      { pulse: 118, bp: '104/66', spo2: 95 }, ['Traction splint', 'Oxygen', 'IV fluids', 'Cervical collar'],
      ['Protected the neck with a collar', 'Splinted the leg and checked the foot pulse', 'Gave oxygen', 'Started IV fluids and repeated blood pressure'],
      'Blood pressure improved on the way. Handed over to the trauma team for surgery review.'),
    c('Severe asthma attack', /asthma|breath|wheez/i, [14, 60], 'College hostel', 'Short of breath and speaking in single words. Own inhaler did not help.',
      { pulse: 124, bp: '138/88', spo2: 89 }, ['Oxygen', 'Nebuliser', 'Pulse oximeter'],
      ['Sat the patient upright', 'Gave oxygen', 'Started a nebuliser', 'Tracked oxygen level continuously'],
      'Oxygen level rose from 89% to 95%. Speaking in sentences at handover.'),
    c('Chest pain, possible angina', /chest|angina|heart/i, [45, 78], 'Office reception', 'Tight chest pain for 30 minutes spreading to the left arm. Sweating, awake.',
      { pulse: 102, bp: '152/94', spo2: 94 }, ['ECG monitor', 'Oxygen', 'Defibrillator on standby'],
      ['Kept the patient at rest, half sitting', 'Recorded an ECG', 'Monitored heart rhythm all the way', 'Alerted the emergency department'],
      'Pain eased. ECG handed over to the cardiology team.'),
    c('Seizure, now recovering', /seizure|fit|epilep|convuls/i, [10, 55], 'Shopping complex', 'Seizure lasted about 3 minutes and has stopped. Drowsy and confused.',
      { pulse: 110, bp: '132/84', spo2: 93, glucose: '98 mg/dL' }, ['Oxygen', 'Suction', 'Glucometer'],
      ['Placed in the recovery position and kept the airway clear', 'Gave oxygen', 'Checked blood sugar', 'Watched for another seizure'],
      'No further seizure. Answering simple questions at handover.'),
    c('Labour with regular contractions', /labou?r|pregnan|contraction/i, [22, 36], 'Residential house', 'Full-term pregnancy with contractions 5 minutes apart. Waters have broken.',
      { pulse: 98, bp: '122/78', spo2: 98 }, ['Delivery kit', 'Oxygen', 'Warm blankets'],
      ['Helped the patient lie on the left side', 'Timed the contractions', 'Kept the delivery kit ready', 'Alerted the maternity ward'],
      'Mother stable. Handed over to the maternity ward before delivery.', { gender: 'Female' }),
  ],
  FULL_SCALE: [
    c('Cardiac arrest', /cardiac|collapse|not breathing|heart attack|chest/i, [48, 78], 'Metro station concourse', 'Collapsed and not breathing normally. A bystander has started chest compressions.',
      { pulse: 0, bp: 'Not recordable', spo2: 70 }, ['Defibrillator', 'Bag-valve mask', 'Advanced airway kit', 'Emergency medicines'],
      ['Took over chest compressions', 'Applied the defibrillator and gave a shock', 'Ventilated with a bag-valve mask', 'Pulse returned, started continuous ECG', 'Pre-alerted the cardiac team'],
      'Pulse returned after the second cycle. Handed over to intensive care on breathing support.'),
    c('Major highway collision', /accident|crash|collision|highway|trauma/i, [20, 60], 'Highway, near the toll plaza', 'Car and truck collision. Heavy bleeding from the leg, pale and confused.',
      { pulse: 138, bp: '78/46', spo2: 88 }, ['Tourniquet', 'Spinal board', 'Oxygen', 'IV fluids', 'Ventilator'],
      ['Applied a tourniquet to stop the bleeding', 'Secured the spine on a board', 'Gave high-flow oxygen', 'Started two IV lines', 'Activated the trauma team'],
      'Bleeding controlled. Blood pressure 96/60 at handover. Taken straight to the operating theatre.'),
    c('Stroke symptoms', /stroke|paraly|slur|face/i, [50, 82], 'Apartment, ground floor', 'Sudden weakness on the right side, drooping face and slurred speech. Started 40 minutes ago.',
      { pulse: 92, bp: '188/108', spo2: 94, glucose: '132 mg/dL' }, ['Cardiac monitor', 'Oxygen', 'Glucometer'],
      ['Completed the face, arm and speech check', 'Noted the exact time symptoms started', 'Checked blood sugar', 'Kept the airway clear', 'Pre-alerted the stroke unit'],
      'Reached hospital inside the treatment window. Taken directly for a brain scan.'),
    c('Severe burns from a house fire', /fire|burn|smoke/i, [20, 65], 'Two-storey house', 'Pulled from a smoke-filled room. Burns on chest and arms, hoarse voice.',
      { pulse: 132, bp: '98/60', spo2: 86 }, ['High-flow oxygen', 'Burn sheets', 'Advanced airway kit', 'IV fluids'],
      ['Gave high-flow oxygen', 'Covered the burns with sterile sheets', 'Started IV fluids', 'Prepared for breathing support', 'Pre-alerted the burns unit'],
      'Oxygen level 95% at handover. Admitted to the burns intensive care unit.'),
    c('Fall from height with head injury', /head|height|unconscious|roof/i, [20, 55], 'Construction site', 'Fell about 5 metres. Unconscious with a head wound and noisy breathing.',
      { pulse: 58, bp: '170/96', spo2: 87 }, ['Cervical collar', 'Spinal board', 'Ventilator', 'Suction'],
      ['Opened the airway while protecting the neck', 'Assisted breathing with oxygen', 'Secured on a spinal board', 'Controlled bleeding from the scalp', 'Pre-alerted neurosurgery'],
      'Airway secured and oxygen level 97%. Handed over to the neurosurgical team.'),
  ],
};

const SEVERITY = { FIRST_AID_BIKE: 'minor', MINI_VAN: 'minor', MID_SIZE: 'serious', FULL_SCALE: 'critical' };

const any = (list) => list[Math.floor(Math.random() * list.length)];

/**
 * A case for a vehicle type.
 *  notes   the patient's own words: use a case that fits them, or keep their words when none does
 *  avoid   titles seen recently, so cases do not repeat back to back
 *  invent  true for simulated patients (also makes up age and gender)
 */
function pickCase(categoryCode, { notes = null, avoid = [], invent = false, gender = null } = {}) {
  let pool = CASES[categoryCode] || CASES.MINI_VAN;
  if (gender) pool = pool.filter((x) => !x.gender || x.gender === gender);
  let found;
  if (notes) found = pool.find((x) => x.match.test(notes));
  else {
    if (!invent) pool = pool.filter((x) => !x.gender);
    const fresh = pool.filter((x) => !avoid.includes(x.title));
    found = any(fresh.length ? fresh : pool);
  }
  const severity = SEVERITY[categoryCode] || 'minor';
  if (!found) {
    return {
      title: 'Medical assistance', severity, situation: notes, vitals: null, equipment: [],
      steps: ['Assessed the patient on arrival', 'Checked pulse, blood pressure and oxygen level', 'Gave care for the reported problem'],
      outcome: 'Patient assessed and cared for. Stable at the end of the visit.', age: null, gender: null,
    };
  }
  const [lo, hi] = found.ages;
  return { ...found, severity, age: invent ? lo + Math.floor(Math.random() * (hi - lo + 1)) : null, gender: invent ? gender : null };
}

/** The Mini Van trip that follows first aid continues the same story. */
function transferCase(parent) {
  return {
    title: `Hospital check after first aid: ${parent.title}`.slice(0, 160),
    severity: 'minor',
    situation: `First aid was already given on the spot. ${parent.situation}`.slice(0, 500),
    vitals: parent.vitals, equipment: ['Stretcher', 'First-aid kit'],
    steps: ['Reviewed the first-aid report', 'Checked the dressing and vital signs', 'Monitored the patient on the way'],
    outcome: 'Stable throughout. Handed over with the first-aid report for further checks.', age: null, gender: null,
  };
}

module.exports = { pickCase, transferCase, CASES };
