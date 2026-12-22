import { vehicleSvg } from '../lib/vehicles';

/**
 * Drawing of a service's vehicle. `driving` turns the wheels, `alert` flashes the warning lights.
 * It is decoration: the service name is always written next to it.
 */
export default function Vehicle({ code, scale = 0.6, driving = false, alert = false, className = '' }) {
  return (
    <span
      className={`veh ${driving ? 'driving' : ''} ${alert ? 'flashing' : ''} ${className}`}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: vehicleSvg(code, scale) }}
    />
  );
}

/** One or more vehicles driving along a moving road. */
export function Road({ codes, scale = 0.8 }) {
  return (
    <div className="road" aria-hidden="true">
      <div className="road-vehicles">
        {codes.map((c) => <Vehicle key={c} code={c} scale={scale} driving alert />)}
      </div>
      <div className="road-line" />
    </div>
  );
}
