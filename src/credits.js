// Operasi saldo token — selalu dipanggil di dalam transaksi (client pg)
class CreditError extends Error {
  constructor(message, needed, balance) {
    super(message);
    this.status = 402;
    this.needed = needed;
    this.balance = balance;
  }
}

/**
 * Ubah saldo user (+ tambah, - kurang) & catat transaksinya.
 * Baris user dikunci (FOR UPDATE) agar aman dari request bersamaan.
 */
async function changeCredit(db, userId, amount, type, refId, description) {
  const { rows } = await db.query('SELECT credit_balance FROM users WHERE id=$1 FOR UPDATE', [userId]);
  if (!rows.length) throw new Error('User tidak ditemukan');
  const balance = rows[0].credit_balance;
  const after = balance + amount;
  if (after < 0) {
    throw new CreditError(
      `Saldo token tidak cukup. Dibutuhkan ${-amount} token, saldo Anda ${balance} token.`, -amount, balance);
  }
  await db.query('UPDATE users SET credit_balance=$1 WHERE id=$2', [after, userId]);
  await db.query(
    `INSERT INTO credit_transactions (user_id, amount, type, ref_id, description, balance_after)
     VALUES ($1,$2,$3,$4,$5,$6)`, [userId, amount, type, refId || null, description || null, after]);
  return after;
}

module.exports = { changeCredit, CreditError };
