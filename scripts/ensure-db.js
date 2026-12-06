const { Client } = require('pg');

/** Pastikan database target (PGDATABASE) sudah dibuat; buat otomatis jika belum ada. */
async function ensureDatabase() {
  const dbName = process.env.PGDATABASE || 'siaga_event';
  if (!/^[a-zA-Z0-9_]+$/.test(dbName)) {
    throw new Error(`Nama database tidak valid: ${dbName}`);
  }
  const client = new Client({
    host: process.env.PGHOST || 'localhost',
    port: Number(process.env.PGPORT || 5432),
    user: process.env.PGUSER || 'postgres',
    password: process.env.PGPASSWORD || 'postgres',
    database: 'postgres',
  });
  await client.connect();
  try {
    const res = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (!res.rows.length) {
      await client.query(`CREATE DATABASE "${dbName}"`);
      console.log(`✓ Database "${dbName}" dibuat`);
    }
  } finally {
    await client.end();
  }
}

module.exports = { ensureDatabase };
