const router = require('express').Router();
const { query } = require('../db');
const { requireAuth } = require('../auth');
const { ah, toInt } = require('../util');

router.use(requireAuth);

router.get('/', ah(async (req, res) => {
  const { rows } = await query('SELECT * FROM notifications WHERE user_id=$1 ORDER BY id DESC LIMIT 40', [req.user.id]);
  res.json(rows);
}));

router.post('/read-all', ah(async (req, res) => {
  await query('UPDATE notifications SET read_at=NOW() WHERE user_id=$1 AND read_at IS NULL', [req.user.id]);
  res.json({ ok: true });
}));

router.post('/:id/read', ah(async (req, res) => {
  await query('UPDATE notifications SET read_at=NOW() WHERE id=$1 AND user_id=$2', [toInt(req.params.id), req.user.id]);
  res.json({ ok: true });
}));

module.exports = router;
