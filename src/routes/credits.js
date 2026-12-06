// Saldo token & top up (client)
const router = require('express').Router();
const { query, tx } = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { changeCredit } = require('../credits');
const { proofUpload, publicPath } = require('../upload');
const { notify } = require('../realtime');
const { ah, bad, toInt } = require('../util');

router.use(requireAuth, requireRole('client'));

const METHODS = ['transfer_bank', 'qris', 'ewallet', 'virtual_account'];

async function getSetting(key, def) {
  const { rows } = await query('SELECT value FROM settings WHERE key=$1', [key]);
  return rows.length ? rows[0].value : def;
}

router.get('/', ah(async (req, res) => {
  const [bal, txs, pkgs, topups, sizes] = await Promise.all([
    query('SELECT credit_balance FROM users WHERE id=$1', [req.user.id]),
    query('SELECT * FROM credit_transactions WHERE user_id=$1 ORDER BY id DESC LIMIT 100', [req.user.id]),
    query('SELECT * FROM topup_packages WHERE is_active ORDER BY sort_order, tokens'),
    query('SELECT * FROM topups WHERE user_id=$1 ORDER BY id DESC LIMIT 50', [req.user.id]),
    query('SELECT * FROM event_sizes ORDER BY sort_order'),
  ]);
  res.json({
    balance: bal.rows[0].credit_balance,
    transactions: txs.rows,
    packages: pkgs.rows,
    topups: topups.rows,
    event_sizes: sizes.rows,
    token_price: Number(await getSetting('token_price', 1000)),
    payment_info: await getSetting('payment_info', {}),
    auto_approve: process.env.TOPUP_AUTO_APPROVE === 'true',
  });
}));

router.post('/topup', proofUpload.single('proof'), ah(async (req, res) => {
  const method = req.body.method;
  if (!METHODS.includes(method)) throw bad('Metode pembayaran tidak valid');
  let tokens, price, packageId = null;
  if (toInt(req.body.package_id)) {
    const p = await query('SELECT * FROM topup_packages WHERE id=$1 AND is_active', [toInt(req.body.package_id)]);
    if (!p.rows.length) throw bad('Paket tidak ditemukan');
    packageId = p.rows[0].id;
    tokens = p.rows[0].tokens + p.rows[0].bonus;
    price = p.rows[0].price;
  } else {
    tokens = toInt(req.body.tokens);
    if (!tokens || tokens < 10 || tokens > 100000) throw bad('Jumlah token custom 10 – 100.000');
    price = tokens * Number(await getSetting('token_price', 1000));
  }
  const auto = process.env.TOPUP_AUTO_APPROVE === 'true';
  const proof = req.file ? publicPath(req.file) : null;

  const topup = await tx(async (db) => {
    const { rows } = await db.query(
      `INSERT INTO topups (user_id, package_id, tokens, price, method, proof_path, note, status, processed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [req.user.id, packageId, tokens, price, method, proof, (req.body.note || '').slice(0, 255) || null,
        auto ? 'paid' : 'pending', auto ? new Date() : null]);
    if (auto) {
      await changeCredit(db, req.user.id, tokens, 'topup', rows[0].id, `Top up #${rows[0].id} (${tokens} token)`);
    } else {
      const admins = await db.query(`SELECT id FROM users WHERE role='admin' AND is_active`);
      for (const a of admins.rows) {
        await notify(a.id, 'Top up menunggu verifikasi', `${req.user.name} mengajukan top up ${tokens} token.`, '/admin/topup.html', db);
      }
    }
    return rows[0];
  });
  res.status(201).json(topup);
}));

module.exports = router;
