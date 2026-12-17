const SEVERITY = { minor: 'Minor', serious: 'Serious', critical: 'Critical' };
const VITALS = [['pulse', 'Pulse', '/min'], ['bp', 'Blood pressure', ''], ['spo2', 'Oxygen', '%'], ['temp', 'Temperature', ''], ['glucose', 'Blood sugar', '']];

export function SeverityChip({ severity }) {
  return severity ? <span className={`chip sev-${severity}`}>{SEVERITY[severity]}</span> : null;
}

const person = (c, name) => [name, c.patient_gender, c.patient_age && `${c.patient_age} yrs`].filter(Boolean).join(' · ');

/** What is wrong with the patient. `kit` lists equipment to bring, `vitals` shows measurements. */
export function CaseCard({ c, name, kit = false, vitals = false }) {
  if (!c) return null;
  const v = vitals && c.vitals ? VITALS.filter(([k]) => c.vitals[k] !== undefined) : [];
  return (
    <div className={`case case-${c.severity}`}>
      <div className="case-head">
        <b>{c.title}</b>
        <SeverityChip severity={c.severity} />
      </div>
      {name && <div className="muted small">{person(c, name)}</div>}
      <p>{c.situation}</p>
      {v.length > 0 && (
        <div className="vitals">
          {v.map(([k, label, unit]) => (
            <div key={k}><span>{label}</span><b>{c.vitals[k]}{unit && <small>{unit}</small>}</b></div>
          ))}
        </div>
      )}
      {kit && c.equipment?.length > 0 && (
        <div className="kit"><span className="muted tiny">Get ready:</span>{c.equipment.map((e) => <span key={e} className="kit-item">{e}</span>)}</div>
      )}
    </div>
  );
}

