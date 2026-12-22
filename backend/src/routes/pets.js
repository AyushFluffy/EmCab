/**
 * The logged-in person's pets. A saved pet can be picked when booking a pet service; its driver then
 * sees the profile while the trip is active.
 */
const router = require('express').Router();
const { query, one } = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { HttpError, ah } = require('../utils');
const { petsOf, ownPet, petFields } = require('../services/pets');
const { parsePhoto } = require('../services/photo');

const MAX_PETS = 10;

router.use(requireAuth);

router.get('/', ah(async (req, res) => res.json({ pets: await petsOf(req.user.id) })));

router.post('/', ah(async (req, res) => {
  const fields = petFields(req.body);
  const { n } = await one('SELECT COUNT(*) AS n FROM pets WHERE owner_id = ?', [req.user.id]);
  if (n >= MAX_PETS) throw new HttpError(409, `You can save up to ${MAX_PETS} pets`);
  const ins = await query('INSERT INTO pets SET ?', [{ ...fields, owner_id: req.user.id }]);
  res.status(201).json({ pet: await ownPet(ins.insertId, req.user.id) });
}));

router.put('/:id', ah(async (req, res) => {
  const pet = await ownPet(req.params.id, req.user.id);
  await query('UPDATE pets SET ? WHERE id = ?', [petFields(req.body), pet.id]);
  res.json({ pet: await ownPet(pet.id, req.user.id) });
}));

/** Past bookings keep the pet's name and type. */
router.delete('/:id', ah(async (req, res) => {
  const pet = await ownPet(req.params.id, req.user.id);
  await query('DELETE FROM pets WHERE id = ?', [pet.id]);
  res.json({ ok: true });
}));

router.put('/:id/photo', ah(async (req, res) => {
  const pet = await ownPet(req.params.id, req.user.id);
  const { buf, type, key } = parsePhoto(req.body.image);
  await query('UPDATE pets SET photo = ?, photo_type = ?, photo_key = ? WHERE id = ?', [buf, type, key, pet.id]);
  res.json({ pet: await ownPet(pet.id, req.user.id) });
}));

router.delete('/:id/photo', ah(async (req, res) => {
  const pet = await ownPet(req.params.id, req.user.id);
  await query('UPDATE pets SET photo = NULL, photo_type = NULL, photo_key = NULL WHERE id = ?', [pet.id]);
  res.json({ pet: await ownPet(pet.id, req.user.id) });
}));

module.exports = router;
