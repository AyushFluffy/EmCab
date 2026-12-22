const router = require('express').Router();
const { one } = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { HttpError, ah } = require('../utils');
const { ask, fromGuide } = require('../services/firstAid');

router.use(requireAuth);

const WINDOW_MS = 5 * 60000;
const MAX_AI = 20; // AI answers per person per window; after that the built-in guide answers
const used = new Map(); // user id -> recent request times
setInterval(() => {
  for (const [id, times] of used) if (Date.now() - times[times.length - 1] > WINDOW_MS) used.delete(id);
}, WINDOW_MS).unref();

/** First-aid chat. The conversation is not stored: the browser sends the recent messages each time. */
router.post('/', ah(async (req, res) => {
  const raw = Array.isArray(req.body.messages) ? req.body.messages : [];
  const history = raw
    .filter((m) => ['user', 'assistant'].includes(m?.role) && typeof m.text === 'string' && m.text.trim())
    .slice(-11)
    .map((m) => ({ role: m.role, text: m.text.trim().slice(0, 1000) }));
  while (history.length && history[0].role !== 'user') history.shift();
  if (history[history.length - 1]?.role !== 'user') throw new HttpError(400, 'Write a message first');

  const now = Date.now();
  const recent = (used.get(req.user.id) || []).filter((x) => now - x < WINDOW_MS);
  if (recent.length >= MAX_AI) return res.json(fromGuide(history[history.length - 1].text));
  used.set(req.user.id, [...recent, now]);

  const b = await one(
    `SELECT b.status, c.name FROM bookings b JOIN service_categories c ON c.id = b.category_id
      WHERE b.citizen_id = ? AND c.for_pets = 0 AND b.status IN ('searching','accepted','arrived','picked_up') LIMIT 1`,
    [req.user.id]
  );
  const context = b
    ? `This person already has an EmCab ${b.name} booked (status: ${b.status}). Do not tell them to tap SOS or book again: set service to "NONE" and say what to do until the crew is with them. If life is at risk, still mention 108.`
    : null;
  const out = await ask(history, context);
  res.json(b ? { ...out, service: null } : out);
}));

module.exports = router;
