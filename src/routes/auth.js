const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { query, tx } = require('../db');
const { signToken, requireAuth } = require('../auth');
const { changeCredit } = require('../credits');
const { ah, bad } = require('../util');

const cookieOpts = {
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.COOKIE_SECURE === 'true',
  maxAge: 7 * 24 * 3600 * 1000,
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Registrasi client
router.post('/register', ah(async (req, res) => {
  const { name, email, password, phone, organization } = req.body;
  if (!name || !name.trim()) throw bad('Nama wajib diisi');
  if (!EMAIL_RE.test(email || '')) throw bad('Email tidak valid');
  if (!password || password.length < 6) throw bad('Password minimal 6 karakter');

  const exists = await query('SELECT 1 FROM users WHERE LOWER(email)=LOWER($1)', [email]);
  if (exists.rows.length) throw bad('Email sudah terdaftar');

  const hash = await bcrypt.hash(password, 10);
  const user = await tx(async (db) => {
    const { rows } = await db.query(
      `INSERT INTO users (name, email, password_hash, role, phone, organization)
       VALUES ($1,LOWER($2),$3,'client',$4,$5) RETURNING id, name, email, role`,
      [name.trim(), email.trim(), hash, phone || null, organization || null]);
    const bonusRow = await db.query(`SELECT value FROM settings WHERE key='signup_bonus'`);
    const bonus = bonusRow.rows[0] ? Number(bonusRow.rows[0].value) : 0;
    if (bonus > 0) await changeCredit(db, rows[0].id, bonus, 'bonus', null, 'Bonus pendaftaran');
    return rows[0];
  });

  const token = signToken(user);
  res.cookie('token', token, cookieOpts);
  res.status(201).json({ token, user });
}));

// Login semua role (web: cookie, mobile: pakai token dari respons)
router.post('/login', ah(async (req, res) => {
  const { email, password } = req.body;
  const { rows } = await query('SELECT * FROM users WHERE LOWER(email)=LOWER($1)', [email || '']);
  const u = rows[0];
  if (!u || !(await bcrypt.compare(password || '', u.password_hash))) throw bad('Email atau password salah');
  if (!u.is_active) throw bad('Akun dinonaktifkan, hubungi admin');
  const token = signToken(u);
  res.cookie('token', token, cookieOpts);
  res.json({ token, user: { id: u.id, name: u.name, email: u.email, role: u.role } });
}));

router.post('/logout', (_req, res) => {
  res.clearCookie('token');
  res.json({ ok: true });
});

router.get('/me', requireAuth, ah(async (req, res) => {
  const unread = await query('SELECT COUNT(*)::int AS n FROM notifications WHERE user_id=$1 AND read_at IS NULL', [req.user.id]);
  res.json({ ...req.user, unread_notifications: unread.rows[0].n });
}));

router.put('/me', requireAuth, ah(async (req, res) => {
  const { name, phone, organization } = req.body;
  if (!name || !name.trim()) throw bad('Nama wajib diisi');
  await query('UPDATE users SET name=$1, phone=$2, organization=$3 WHERE id=$4',
    [name.trim(), phone || null, organization || null, req.user.id]);
  res.json({ ok: true });
}));

router.put('/me/password', requireAuth, ah(async (req, res) => {
  const { old_password, new_password } = req.body;
  if (!new_password || new_password.length < 6) throw bad('Password baru minimal 6 karakter');
  const { rows } = await query('SELECT password_hash FROM users WHERE id=$1', [req.user.id]);
  if (!(await bcrypt.compare(old_password || '', rows[0].password_hash))) throw bad('Password lama salah');
  await query('UPDATE users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(new_password, 10), req.user.id]);
  res.json({ ok: true });
}));

module.exports = router;
