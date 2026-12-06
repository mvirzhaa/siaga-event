/**
 * Seed akun awal untuk setiap role (admin, client, personnel) secara idempoten.
 * Otomatis membuat database (jika belum ada) dan menerapkan schema.sql.
 *
 *   npm run db:seed
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { ensureDatabase } = require('./ensure-db');
const { pool } = require('../src/db');

const ACCOUNTS = [
  {
    role: 'admin',
    name: 'Administrator',
    email: process.env.SEED_ADMIN_EMAIL || 'admin@siagaevent.id',
    password: process.env.SEED_ADMIN_PASSWORD || 'admin123',
    phone: '0811-0000-0001',
    organization: 'SiagaEvent',
  },
  {
    role: 'client',
    name: 'Client Event',
    email: process.env.SEED_CLIENT_EMAIL || 'client@siagaevent.id',
    password: process.env.SEED_CLIENT_PASSWORD || 'client123',
    phone: '0812-3456-7890',
    organization: 'EO Kampus UIKA',
    credit_balance: 100,
  },
  {
    role: 'personnel',
    name: 'Personel Security',
    email: process.env.SEED_PERSONNEL_EMAIL || 'personel@siagaevent.id',
    password: process.env.SEED_PERSONNEL_PASSWORD || 'personel123',
    phone: '0813-0000-0001',
    organization: null,
  },
];

async function run() {
  await ensureDatabase();
  const db = await pool.connect();
  try {
    await db.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
    console.log('✓ Skema database siap');

    await db.query('BEGIN');

    // Master data minimal agar aplikasi langsung berjalan
    await db.query(`INSERT INTO settings (key, value) VALUES
      ('signup_bonus', '0'),
      ('token_price', '1000'),
      ('payment_info', '{"bank":"Bank Syariah Indonesia (BSI)","account_no":"7123456789","account_name":"PT Siaga Event Nusantara","qris_note":"Scan QRIS di kasir / aplikasi bank","ewallet":"OVO / GoPay / DANA 0812-0000-0000"}')
      ON CONFLICT (key) DO NOTHING`);
    await db.query(`INSERT INTO event_sizes (code, label, token_cost, description, sort_order) VALUES
      ('kecil','Kecil',20,'Hingga ± 500 peserta',1),
      ('sedang','Sedang',50,'± 500 – 5.000 peserta',2),
      ('besar','Besar',100,'Lebih dari 5.000 peserta',3)
      ON CONFLICT (code) DO NOTHING`);
    for (const [n, i] of [['Konser', '🎤'], ['Olahraga', '⚽'], ['Keagamaan', '🕌'], ['Seminar / Konferensi', '🎓'],
      ['Pameran / Expo', '🏛️'], ['Festival', '🎪'], ['Pernikahan', '💍'], ['Kunjungan VIP', '🎖️']]) {
      await db.query('INSERT INTO event_types (name, icon) VALUES ($1,$2) ON CONFLICT (name) DO NOTHING', [n, i]);
    }
    for (const [code, name, color, icon] of [
      ['security', 'Security', '#1d4ed8', '🛡️'],
      ['kesehatan', 'Tenaga Kesehatan', '#dc2626', '⛑️'],
      ['bodyguard', 'Bodyguard', '#111827', '🕶️'],
      ['kebersihan', 'Kebersihan', '#0d9488', '🧹'],
    ]) {
      await db.query('INSERT INTO personnel_categories (code, name, color, icon) VALUES ($1,$2,$3,$4) ON CONFLICT (code) DO NOTHING',
        [code, name, color, icon]);
    }

    // Seed akun tiap role
    for (const acc of ACCOUNTS) {
      const existing = await db.query('SELECT id FROM users WHERE email = $1', [acc.email]);
      if (existing.rows.length) {
        console.log(`• [${acc.role}] ${acc.email} sudah ada (dilewati)`);
        continue;
      }
      const hash = await bcrypt.hash(acc.password, 10);
      const u = await db.query(
        `INSERT INTO users (name, email, password_hash, role, phone, organization, credit_balance)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [acc.name, acc.email, hash, acc.role, acc.phone, acc.organization, acc.credit_balance || 0]
      );
      const userId = u.rows[0].id;

      if (acc.credit_balance) {
        await db.query(
          `INSERT INTO credit_transactions (user_id, amount, type, description, balance_after)
           VALUES ($1,$2,'bonus','Saldo awal seed client',$2)`,
          [userId, acc.credit_balance]
        );
      }

      if (acc.role === 'personnel') {
        await db.query(
          `INSERT INTO personnel (user_id, category, full_name, gender, phone, health_status, skills, languages, experience_years, scores, daily_rate)
           VALUES ($1,'security',$2,'L',$3,'Sehat - Layak Tugas Lapangan',$4,$5,3,$6,300000)
           ON CONFLICT (user_id) DO NOTHING`,
          [
            userId,
            acc.name,
            acc.phone,
            ['Crowd control', 'Patroli area', 'Pengamanan pintu masuk'],
            JSON.stringify([{ lang: 'Indonesia', level: 'Fasih' }]),
            JSON.stringify({ fisik: 80, komunikasi: 75, disiplin: 82, kesigapan: 80, teknis: 70, kepemimpinan: 68 }),
          ]
        );
      }
      console.log(`✓ [${acc.role}] ${acc.email} / ${acc.password} dibuat`);
    }

    await db.query('COMMIT');
    console.log('\nSeed role selesai.');
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    console.error('Gagal seed:', e.message);
    process.exitCode = 1;
  } finally {
    db.release();
    await pool.end();
  }
}

run();
