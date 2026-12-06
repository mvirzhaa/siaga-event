// Logika voucher event gratis: pembuatan kode, validasi, dan pemakaian (atomik)
const crypto = require('crypto');
const { bad } = require('./util');

// Tanpa karakter yang mudah tertukar (0/O, 1/I/L)
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const normalizeCode = (s) => String(s || '').toUpperCase().replace(/\s+/g, '').trim();

function randomChunk(n) {
  let out = '';
  for (let i = 0; i < n; i++) out += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return out;
}

/** Contoh hasil: SIAGA-K7QM-4XHD */
function generateCode(prefix = 'SIAGA') {
  return `${prefix}-${randomChunk(4)}-${randomChunk(4)}`;
}

/**
 * Periksa apakah voucher boleh dipakai untuk ukuran event tertentu.
 * Melempar HttpError(400) berisi alasan yang bisa ditampilkan ke client.
 */
function assertUsable(v, sizeCode, sizeLabels = {}) {
  if (!v) throw bad('Kode voucher tidak ditemukan');
  if (!v.is_active) throw bad('Voucher ini sudah dinonaktifkan');
  const now = new Date();
  if (v.valid_from && new Date(v.valid_from) > now) throw bad('Voucher belum berlaku');
  if (v.expires_at && new Date(v.expires_at) < now) throw bad('Voucher sudah kedaluwarsa');
  if (v.used_count >= v.max_uses) throw bad('Kuota voucher ini sudah habis');
  if (v.size_code && sizeCode && v.size_code !== sizeCode) {
    throw bad(`Voucher ini hanya berlaku untuk event ukuran ${sizeLabels[v.size_code] || v.size_code}`);
  }
}

/** Ambil voucher dengan kunci baris (dipakai di dalam transaksi) */
async function lockVoucher(db, code) {
  const { rows } = await db.query('SELECT * FROM vouchers WHERE code=$1 FOR UPDATE', [normalizeCode(code)]);
  return rows[0] || null;
}

module.exports = { normalizeCode, generateCode, assertUsable, lockVoucher };
