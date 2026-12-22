import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { get } from '../lib/api';
import { useAuth, homeFor } from '../lib/auth';
import { band, BEST_FOR } from '../lib/format';
import Vehicle, { Road } from '../components/Vehicle';

function ServiceGrid({ cats }) {
  return (
    <div className="service-grid">
      {cats.map((c) => (
        <div key={c.id} className="service-card">
          <div className="service-icon"><Vehicle code={c.code} scale={1.2} /></div>
          <h3>{c.name}</h3>
          {BEST_FOR[c.code] && <b className="small">{BEST_FOR[c.code]}</b>}
          <p>{c.description}</p>
          <div className="service-price">{band(c)}</div>
        </div>
      ))}
    </div>
  );
}

export default function Landing() {
  const { user } = useAuth();
  const [cats, setCats] = useState([]);
  const [err, setErr] = useState(null);

  useEffect(() => {
    get('/categories').then((d) => setCats(d.categories)).catch((e) => setErr(e.message));
  }, []);

  return (
    <div className="landing">
      <section className="hero">
        <div className="hero-text">
          <span className="pill pill-red">24×7 Emergency</span>
          <h1>Help is on the way,<br />in seconds.</h1>
          <p>Book a first-aid bike or a fully equipped ambulance. See who is coming, where they are, and what it costs — before you book. Dogs and cats get their own rides to the vet too.</p>
          <div className="hero-cta">
            {user ? (
              <Link to={homeFor(user)} className="btn btn-red btn-lg">Open EmCab</Link>
            ) : (
              <>
                <Link to="/register" className="btn btn-red btn-lg">Book an ambulance</Link>
                <Link to="/driver/register" className="btn btn-ghost btn-lg">Drive with EmCab</Link>
              </>
            )}
          </div>
        </div>
        <div className="hero-card">
          <div className="hero-step"><span>1</span>Share your location — GPS or drop a pin</div>
          <div className="hero-step"><span>2</span>Pick the service you need</div>
          <div className="hero-step"><span>3</span>Track your driver live with ETA</div>
          <div className="hero-step"><span>4</span>Get the invoice & treatment summary</div>
        </div>
      </section>
      <Road codes={['PET_AUTO', 'FIRST_AID_BIKE', 'MINI_VAN', 'MID_SIZE', 'FULL_SCALE']} scale={0.95} />

      <section className="section">
        <h2>Services</h2>
        {err && <div className="alert alert-error">{err}</div>}
        <ServiceGrid cats={cats.filter((c) => !c.for_pets)} />
        <p className="muted small">Final price depends on distance, time of day and location. Changing service after booking adds ₹1,000.</p>
        {cats.some((c) => c.for_pets) && (
          <>
            <h2>🐾 For dogs and cats</h2>
            <p className="muted">A ride to a vet clinic in Bengaluru. You travel with your pet.</p>
            <ServiceGrid cats={cats.filter((c) => c.for_pets)} />
          </>
        )}
      </section>
    </div>
  );
}
