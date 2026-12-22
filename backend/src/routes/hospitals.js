const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');
const { ah, lat, lng } = require('../utils');
const { nearest } = require('../services/hospitals');

router.use(requireAuth);

/** GET /api/hospitals?lat=&lng=&q=&all=1&kind=vet — nearest hospitals (or vet clinics), optionally searched by name, area or pincode. */
router.get('/', ah(async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 60);
  const hospitals = await nearest(lat(req.query.lat, 'lat'), lng(req.query.lng, 'lng'), {
    q, all: req.query.all === '1' || !!q, limit: q ? 15 : 8,
    kind: req.query.kind === 'vet' ? 'vet' : 'human',
  });
  res.json({ hospitals });
}));

module.exports = router;
