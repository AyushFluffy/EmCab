const path = require('path');
require('dotenv').config({ path: process.env.DOTENV_PATH || path.join(__dirname, '../../.env') });

const num = (v, d) => (v === undefined || v === '' ? d : Number(v));

const config = {
  port: num(process.env.PORT, 4000),
  corsOrigin: [
    ...(process.env.CORS_ORIGIN || 'http://localhost:5173').split(',').map((s) => s.trim()),
    'http://localhost', // the Android app
    'capacitor://localhost', // the iPhone app
  ],
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: num(process.env.DB_PORT, 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'emcab',
    socketPath: process.env.DB_SOCKET || undefined,
    // After MySQL restarts, the first login needs its public key. Only allowed when MySQL is on this computer.
    allowPublicKeyRetrieval: ['127.0.0.1', 'localhost', '::1'].includes(process.env.DB_HOST || '127.0.0.1'),
  },
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  offerTimeoutSec: num(process.env.OFFER_TIMEOUT_SEC, 30),
  searchTimeoutSec: num(process.env.SEARCH_TIMEOUT_SEC, 300),
  matchRadiusKm: num(process.env.MATCH_RADIUS_KM, 50),
  locationFreshSec: num(process.env.LOCATION_FRESH_SEC, 300),
  // OSRM server for road routes and distances. "off" = straight lines only.
  routingUrl: process.env.ROUTING_URL === 'off' ? '' : (process.env.ROUTING_URL || 'https://router.project-osrm.org').replace(/\/+$/, ''),
  routingGapMs: 0, // set below
  serviceChangeFee: num(process.env.SERVICE_CHANGE_FEE, 1000),
  hospitalTransferFee: num(process.env.HOSPITAL_TRANSFER_FEE, 2000),
  transferWindowMin: num(process.env.TRANSFER_WINDOW_MIN, 120),
  nightMultiplier: num(process.env.NIGHT_MULTIPLIER, 1.2),
  // Card and netbanking stay in test mode (no money moves) until a payment gateway is connected.
  // Drivers keep this % of each completed trip's fare; EmCab keeps the rest.
  driverSharePct: num(process.env.DRIVER_SHARE_PCT, 70),
  // Medicine delivery: minutes from accepting the price to the door, how far a pharmacy may be, the delivery fee,
  // and how long a pharmacy has to answer and a patient has to accept the price.
  medTargetMin: num(process.env.MED_TARGET_MIN, 15),
  medRadiusKm: num(process.env.MED_RADIUS_KM, 3),
  medDeliveryFee: num(process.env.MED_DELIVERY_FEE, 30),
  medResponseSec: num(process.env.MED_RESPONSE_SEC, 180),
  medQuoteSec: num(process.env.MED_QUOTE_SEC, 600),
  paymentMode: process.env.PAYMENT_MODE || 'test',
  upiId: process.env.UPI_ID || '', // optional: shown under the QR and used for the "open UPI app" link
  upiPayee: process.env.UPI_PAYEE_NAME || 'EmCab',
  // Where the app is opened from; used to build the link in password reset emails.
  appUrl: (process.env.APP_URL || (process.env.CORS_ORIGIN || 'http://localhost:5173').split(',')[0]).trim().replace(/\/+$/, ''),
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: num(process.env.SMTP_PORT, 587),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
  },
  mailFrom: process.env.MAIL_FROM || process.env.SMTP_USER || 'EmCab <no-reply@emcab.local>',
  // Encrypts drivers' bank account numbers. If unset, a key is derived from JWT_SECRET.
  dataKey: process.env.DATA_KEY || '',
  demoMode: process.env.DEMO_MODE === 'true',
  demoStepMs: num(process.env.DEMO_STEP_MS, 1500),
  demoDriversPerService: num(process.env.DEMO_DRIVERS_PER_SERVICE, 3),
  demoCaseGapSec: num(process.env.DEMO_CASE_GAP_SEC, 20),
  demoDomain: '@demo.emcab.local', // email suffix of every simulated driver and patient
};
// The free public server allows about one request per second; your own server has no such limit.
config.routingGapMs = num(process.env.ROUTING_GAP_MS, config.routingUrl.includes('router.project-osrm.org') ? 1000 : 0);

// Without email set up, a reset link can be shown on screen for local testing only (default: in demo mode).
config.showResetLink = !config.smtp.host && (process.env.SHOW_RESET_LINK ? process.env.SHOW_RESET_LINK === 'true' : config.demoMode);

if (!(config.driverSharePct > 0 && config.driverSharePct <= 100)) {
  console.error('DRIVER_SHARE_PCT must be between 1 and 100.');
  process.exit(1);
}

if (!config.jwtSecret || config.jwtSecret.length < 16) {
  console.error('JWT_SECRET is missing or too short. Set it in backend/.env (see .env.example).');
  process.exit(1);
}

module.exports = config;
