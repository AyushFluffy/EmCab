const http = require('http');
const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const config = require('./config/env');
const { query, pool } = require('./config/db');
const { initRealtime } = require('./services/realtime');
const { startSweeper, stopSweeper } = require('./services/matching');
const medicines = require('./services/medicines');
const { ah } = require('./utils');

const app = express();
app.use(cors({ origin: config.corsOrigin, credentials: true }));
app.use(['/api/profile/avatar', '/api/pets'], express.json({ limit: '450kb' })); // photo upload (base64)
app.use('/api/medicines', express.json({ limit: '2200kb' })); // prescription photo
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', ah(async (req, res) => {
  await query('SELECT 1');
  res.json({ ok: true, db: true });
}));
app.use('/api/auth', require('./routes/auth'));
app.get('/api/categories', ah(async (req, res) => {
  const rows = await query('SELECT * FROM service_categories WHERE is_active = 1 ORDER BY sort_order');
  res.json({ categories: rows });
}));
app.get('/api/config', (req, res) => res.json({ demo_mode: config.demoMode, hospital_transfer_fee: config.hospitalTransferFee }));
if (config.demoMode) {
  const { requireAuth, requireDriver } = require('./middleware/auth');
  const { lat, lng } = require('./utils');
  const demo = require('./services/demo');
  // Place simulated drivers around a point (demo/prototype only).
  app.post('/api/demo/spawn', requireAuth, ah(async (req, res) => {
    await demo.spawnAround(lat(req.body.lat), lng(req.body.lng));
    res.json({ ok: true });
  }));
  // Send a simulated patient case to the logged-in driver.
  app.post('/api/demo/case', requireAuth, requireDriver, ah(async (req, res) => {
    res.status(201).json({ booking_id: await demo.caseForDriver({ ...req.user.driver, user_id: req.user.id }) });
  }));
}
app.use('/api/bookings', require('./routes/bookings'));
app.use('/api/drivers', require('./routes/drivers'));
app.use('/api/profile', require('./routes/profile').profile);
app.use('/api/pets', require('./routes/pets'));
app.use('/api/avatars', require('./routes/profile').photos);
app.use('/api/payments', require('./routes/payments').payments);
app.use('/api/medicines', require('./routes/medicines').medicines);
app.use('/api/pharmacy', require('./routes/medicines').pharmacy);
app.use('/api/blood', require('./routes/blood').router);
app.use('/api/hospitals', require('./routes/hospitals'));
app.use('/api/assistant', require('./routes/assistant'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Serve the built frontend in production (frontend/dist), if present.
const dist = path.join(__dirname, '../../frontend/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api|socket\.io).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body' });
  if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Duplicate record' });
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Internal server error' : err.message });
});

const server = http.createServer(app);
const io = initRealtime(server);

if (require.main === module) {
  server.listen(config.port, () => {
    console.log(`EmCab API listening on http://localhost:${config.port}`);
    startSweeper();
    medicines.startSweeper();
    if (config.demoMode) require('./services/demo').startDemoBots();
  });
  const shutdown = () => {
    stopSweeper();
    medicines.stopSweeper();
    // Disconnect browsers too: open WebSockets would otherwise keep the old process alive forever.
    io.close(() => pool.end().finally(() => process.exit(0)));
    server.closeAllConnections();
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = { app, server };
