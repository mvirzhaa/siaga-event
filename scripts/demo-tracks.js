/**
 * Membuat jejak GPS simulasi (patroli antar titik) untuk personel yang bertugas di sebuah event,
 * agar fitur "Putar Ulang Rute" dapat dicoba tanpa harus berjalan sungguhan.
 *
 *   node scripts/demo-tracks.js <event_id> [--replace]
 *
 * Titik dibuat seperti aplikasi mobile: satu titik setiap personel berpindah ±5 meter.
 */
require('dotenv').config();

const STEP_M = 5;

function rng(seed) {
  let s = seed | 0;
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const dist = (a, b) => {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b[0] - a[0]) * r, dLng = (b[1] - a[1]) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};

/** Bangkitkan titik [timeMs, lat, lng, speed] sepanjang daftar waypoint mulai startMs sampai endMs */
function walk(waypoints, startMs, endMs, rand) {
  const pts = [];
  let t = startMs, i = 0, pos = waypoints[0];
  const noise = () => (rand() - 0.5) * 0.000025; // ±1,4 m
  while (t < endMs) {
    const target = waypoints[(i + 1) % waypoints.length];
    const d = dist(pos, target);
    const speed = 0.9 + rand() * 0.8;               // jalan 0,9–1,7 m/s
    const steps = Math.max(1, Math.floor(d / STEP_M));
    for (let k = 1; k <= steps && t < endMs; k++) {
      const f = k / steps;
      const p = [pos[0] + (target[0] - pos[0]) * f, pos[1] + (target[1] - pos[1]) * f];
      t += (d / steps / speed) * 1000;
      pts.push([t, p[0] + noise(), p[1] + noise(), Math.round(speed * 10) / 10]);
    }
    pos = target; i = (i + 1) % waypoints.length;
    t += (60 + rand() * 240) * 1000;                // berhenti / berjaga 1–5 menit di titik
  }
  return pts.filter((p) => p[0] <= endMs);
}

async function generateDemoTracks(db, eventId, { replace = false } = {}) {
  const ev = (await db.query('SELECT * FROM events WHERE id=$1', [eventId])).rows[0];
  if (!ev) throw new Error('Event tidak ditemukan');
  const pins = (await db.query(`SELECT id, geometry FROM map_features WHERE event_id=$1 AND kind='pin' ORDER BY id`, [eventId])).rows
    .map((f) => ({ id: f.id, ll: [f.geometry.coordinates[1], f.geometry.coordinates[0]] }));
  const hires = (await db.query(
    `SELECT h.personnel_id, h.post_feature_id FROM hires h WHERE h.event_id=$1 AND h.status='accepted' ORDER BY h.id`, [eventId])).rows;
  if (!pins.length || !hires.length) return 0;

  const now = Date.now();
  const endMs = Math.min(now, new Date(ev.end_at).getTime());
  const startMs = Math.max(new Date(ev.start_at).getTime() - 30 * 60e3, endMs - 2 * 3600e3);
  if (endMs <= startMs) return 0;
  if (replace) await db.query('DELETE FROM location_logs WHERE event_id=$1', [eventId]);

  let total = 0;
  for (const [n, h] of hires.entries()) {
    const rand = rng(eventId * 1000 + h.personnel_id);
    const post = pins.find((p) => p.id === h.post_feature_id) || pins[n % pins.length];
    const others = pins.filter((p) => p.id !== post.id).sort(() => rand() - 0.5).slice(0, 3);
    const waypoints = [post.ll, ...others.map((p) => p.ll)];
    const offset = n * 4 * 60e3;                  // tiap personel mulai bergiliran
    const pts = walk(waypoints, startMs + offset, endMs, rand);
    for (let i = 0; i < pts.length; i += 500) {
      const chunk = pts.slice(i, i + 500);
      const vals = chunk.map((_, j) => `($1,$2,$${j * 4 + 3},$${j * 4 + 4},$${j * 4 + 5},to_timestamp($${j * 4 + 6}::double precision / 1000),4)`).join(',');
      await db.query(`INSERT INTO location_logs (personnel_id, event_id, lat, lng, speed, created_at, accuracy) VALUES ${vals}`,
        [h.personnel_id, eventId, ...chunk.flatMap((p) => [p[1], p[2], p[3], p[0]])]);
    }
    const last = pts[pts.length - 1];
    if (last) await db.query('UPDATE personnel SET last_lat=$1, last_lng=$2, last_location_at=to_timestamp($3::double precision/1000) WHERE id=$4',
      [last[1], last[2], last[0], h.personnel_id]);
    total += pts.length;
  }
  return total;
}

module.exports = { generateDemoTracks };

if (require.main === module) {
  const { pool } = require('../src/db');
  const eventId = parseInt(process.argv[2], 10);
  if (!eventId) { console.log('Pemakaian: node scripts/demo-tracks.js <event_id> [--replace]'); process.exit(1); }
  generateDemoTracks(pool, eventId, { replace: process.argv.includes('--replace') })
    .then((n) => console.log(`✓ ${n} titik jejak simulasi dibuat untuk event #${eventId}`))
    .catch((e) => { console.error('Gagal:', e.message); process.exitCode = 1; })
    .finally(() => pool.end());
}
