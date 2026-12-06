// Chat teks/gambar/lokasi antara client & personel per hiring + konfigurasi ICE untuk panggilan WebRTC
const router = require('express').Router();
const { query } = require('../db');
const { requireAuth } = require('../auth');
const { emitToUser } = require('../realtime');
const { hireParties } = require('../calls');
const { photoUpload, publicPath } = require('../upload');
const { ah, bad, notFound, forbidden, toInt, toNum } = require('../util');

router.use(requireAuth);
const chatUpload = photoUpload('chat');

async function access(req, hireId) {
  const h = await hireParties(toInt(hireId));
  if (!h) throw notFound('Percakapan tidak ditemukan');
  if (req.user.role === 'admin') return { h, role: null };
  if (req.user.id === h.client_id) return { h, role: 'client', other: h.personnel_user_id };
  if (req.user.id === h.personnel_user_id) return { h, role: 'personnel', other: h.client_id };
  throw forbidden();
}

// ICE server untuk WebRTC (STUN publik + TURN opsional dari .env)
router.get('/ice', (_req, res) => {
  const servers = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  if (process.env.TURN_URL) {
    servers.push({ urls: process.env.TURN_URL.split(','), username: process.env.TURN_USERNAME, credential: process.env.TURN_CREDENTIAL });
  }
  res.json({ iceServers: servers });
});

// Daftar percakapan milik user
router.get('/threads', ah(async (req, res) => {
  const isClient = req.user.role === 'client';
  if (!['client', 'personnel'].includes(req.user.role)) return res.json([]);
  const { rows } = await query(
    `SELECT h.id AS hire_id, h.status, e.id AS event_id, e.name AS event_name,
            p.full_name AS personnel_name, p.photo AS personnel_photo, pc.icon AS category_icon,
            u.name AS client_name, u.organization AS client_org,
            (SELECT row_to_json(m) FROM (SELECT body, kind, sender_role, created_at FROM chat_messages
               WHERE hire_id=h.id ORDER BY id DESC LIMIT 1) m) AS last_message,
            (SELECT COUNT(*)::int FROM chat_messages m WHERE m.hire_id=h.id AND m.read_at IS NULL AND m.sender_user_id<>$1) AS unread
       FROM hires h JOIN events e ON e.id=h.event_id JOIN personnel p ON p.id=h.personnel_id
       JOIN personnel_categories pc ON pc.code=p.category JOIN users u ON u.id=e.client_id
      WHERE ${isClient ? 'e.client_id=$1' : 'p.user_id=$1'} AND h.status IN ('accepted','pending')
        ${req.query.event_id ? 'AND e.id=$2' : ''}
      ORDER BY (SELECT MAX(id) FROM chat_messages m WHERE m.hire_id=h.id) DESC NULLS LAST, e.start_at DESC`,
    req.query.event_id ? [req.user.id, toInt(req.query.event_id)] : [req.user.id]);
  res.json(rows);
}));

router.get('/:hireId/messages', ah(async (req, res) => {
  const { h } = await access(req, req.params.hireId);
  const before = toInt(req.query.before);
  const { rows } = await query(
    `SELECT * FROM (SELECT * FROM chat_messages WHERE hire_id=$1 ${before ? 'AND id<$2' : ''} ORDER BY id DESC LIMIT 50) x ORDER BY id`,
    before ? [h.id, before] : [h.id]);
  res.json({ hire: h, messages: rows });
}));

router.post('/:hireId/messages', chatUpload.single('image'), ah(async (req, res) => {
  const { h, role, other } = await access(req, req.params.hireId);
  if (!role) throw forbidden('Admin hanya dapat membaca percakapan');
  if (!['accepted', 'pending'].includes(h.status)) throw bad('Percakapan sudah ditutup');
  let kind = 'text', body = (req.body.body || '').trim().slice(0, 4000), attachment = null, meta = null;
  if (req.file) { kind = 'image'; attachment = publicPath(req.file); }
  else if (toNum(req.body.lat) !== null && toNum(req.body.lng) !== null) {
    kind = 'location'; meta = { lat: toNum(req.body.lat), lng: toNum(req.body.lng) };
    body = body || 'Berbagi lokasi';
  } else if (!body) throw bad('Pesan kosong');
  const { rows } = await query(
    `INSERT INTO chat_messages (hire_id, sender_user_id, sender_role, body, attachment, kind, meta)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`, [h.id, req.user.id, role, body || null, attachment, kind, meta]);
  const msg = { ...rows[0], event_id: h.event_id, event_name: h.event_name,
    sender_name: role === 'client' ? (h.client_org || h.client_name) : h.personnel_name };
  emitToUser(other, 'chat:message', msg);
  emitToUser(req.user.id, 'chat:message', msg);
  res.status(201).json(msg);
}));

router.post('/:hireId/read', ah(async (req, res) => {
  const { h } = await access(req, req.params.hireId);
  await query('UPDATE chat_messages SET read_at=NOW() WHERE hire_id=$1 AND sender_user_id<>$2 AND read_at IS NULL', [h.id, req.user.id]);
  res.json({ ok: true });
}));

router.get('/:hireId/calls', ah(async (req, res) => {
  const { h } = await access(req, req.params.hireId);
  const { rows } = await query('SELECT * FROM call_logs WHERE hire_id=$1 ORDER BY id DESC LIMIT 30', [h.id]);
  res.json(rows);
}));

module.exports = router;
