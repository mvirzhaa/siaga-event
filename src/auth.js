const jwt = require('jsonwebtoken');
const { query } = require('./db');

const SECRET = () => process.env.JWT_SECRET || 'dev-secret-ganti';

function signToken(user) {
  return jwt.sign({ id: user.id, role: user.role }, SECRET(), {
    expiresIn: process.env.JWT_EXPIRES || '7d',
  });
}

function readToken(req) {
  const h = req.headers.authorization || '';
  if (h.startsWith('Bearer ')) return h.slice(7);
  return req.cookies && req.cookies.token;
}

function verify(token) {
  try { return jwt.verify(token, SECRET()); } catch { return null; }
}

/** Wajib login. Bisa dipakai web (cookie) maupun mobile (Bearer token). */
async function requireAuth(req, res, next) {
  const payload = verify(readToken(req));
  if (!payload) return res.status(401).json({ error: 'Silakan login terlebih dahulu' });
  const { rows } = await query(
    `SELECT u.id, u.name, u.email, u.role, u.phone, u.organization, u.credit_balance, u.is_active,
            p.id AS personnel_id
       FROM users u LEFT JOIN personnel p ON p.user_id = u.id
      WHERE u.id = $1`, [payload.id]);
  const user = rows[0];
  if (!user || !user.is_active) return res.status(401).json({ error: 'Akun tidak aktif' });
  req.user = user;
  next();
}

const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return res.status(403).json({ error: 'Anda tidak memiliki akses ke fitur ini' });
  }
  next();
};

module.exports = { signToken, verify, readToken, requireAuth, requireRole };
