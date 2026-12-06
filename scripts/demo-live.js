/**
 * Simulasi LIVE TRACKING: menggerakkan posisi personel di event yang sedang berlangsung, seperti aplikasi
 * mobile yang mengirim GPS tiap bergerak ±5 m. Lewat API asli, jadi peta client, Monitoring Live admin,
 * dan jejak Putar Ulang Rute ikut bergerak real-time (Socket.IO).
 *
 *   npm run demo:live                              # security01, 1 titik tiap 1,5 detik
 *   npm run demo:live -- --email=bodyguard01@siagaevent.id --interval=1000 --step=8
 *
 * Server harus sedang berjalan (npm start). Hentikan dengan Ctrl+C.
 * Pastikan event sedang berlangsung: jalankan "npm run demo:personel" bila event demo sudah lewat.
 */
require('dotenv').config();

const arg = (name, def) => { const a = process.argv.find((x) => x.startsWith(`--${name}=`)); return a ? a.split('=')[1] : def; };
const BASE = process.env.DEMO_BASE_URL || `http://localhost:${process.env.PORT || 3000}`;
const EMAIL = arg('email', 'security01@siagaevent.id');
const PASSWORD = arg('password', 'personel123');
const INTERVAL = Math.max(300, parseInt(arg('interval', '1500'), 10));
const STEP_M = Math.max(5, parseFloat(arg('step', '5')));

const dist = (a, b) => {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b[0] - a[0]) * r, dLng = (b[1] - a[1]) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};
const bearing = (a, b) => (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI + 360) % 360;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(path, token, body) {
  const res = await fetch(BASE + '/api' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

(async () => {
  let token;
  try {
    const r = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
    token = d.token;
  } catch (e) {
    console.error(`✖ Tidak bisa login ke ${BASE} sebagai ${EMAIL}: ${e.message}\n  Pastikan server berjalan (npm start).`);
    process.exit(1);
  }

  const duty = await api('/portal/duty', token);
  if (!duty.on_duty) {
    console.error('✖ Personel ini sedang tidak bertugas di event yang berlangsung.\n  Jalankan "npm run demo:personel" (membuat Festival Kuliner berlangsung lagi), lalu coba lagi.');
    process.exit(1);
  }
  const pins = duty.features.filter((f) => f.kind === 'pin').map((f) => ({ name: f.name, ll: [f.geometry.coordinates[1], f.geometry.coordinates[0]] }));
  if (pins.length < 2) { console.error('✖ Event ini butuh minimal 2 pin untuk rute patroli.'); process.exit(1); }
  const post = pins.find((p) => p.name === duty.hire.post_name) || pins[0];
  const route = [post, ...pins.filter((p) => p !== post)];

  await api('/portal/tracking', token, { on: true });
  console.log(`▶ Live tracking ${EMAIL} di "${duty.hire.event_name}" — 1 titik tiap ${INTERVAL} ms (±${STEP_M} m). Ctrl+C untuk berhenti.`);
  console.log('  Buka: Client → Kelola Event → Peta Operasi (atau Admin → Monitoring Live), lalu lihat penanda bergerak.\n');

  let pos = (duty.hire.last_lat != null && duty.hire.last_lng != null) ? [Number(duty.hire.last_lat), Number(duty.hire.last_lng)] : route[0].ll;
  let target = 0, sent = 0;
  process.on('SIGINT', () => { console.log(`\n■ Berhenti. ${sent} titik terkirim.`); process.exit(0); });

  for (;;) {
    const goal = route[(target + 1) % route.length];
    const d = dist(pos, goal.ll);
    if (d <= STEP_M) {
      pos = goal.ll; target = (target + 1) % route.length;
      console.log(`  ⌖ tiba di "${goal.name}" — berjaga sebentar`);
      for (let i = 0; i < 3; i++) { await api('/portal/location', token, { lat: pos[0], lng: pos[1], accuracy: 4, speed: 0 }); sent++; await sleep(INTERVAL); }
      continue;
    }
    const f = STEP_M / d;
    const next = [pos[0] + (goal.ll[0] - pos[0]) * f, pos[1] + (goal.ll[1] - pos[1]) * f];
    const noisy = [next[0] + (Math.random() - 0.5) * 0.00001, next[1] + (Math.random() - 0.5) * 0.00001];
    try {
      await api('/portal/location', token, { lat: noisy[0], lng: noisy[1], accuracy: 4, speed: Math.round((STEP_M / (INTERVAL / 1000)) * 10) / 10, heading: Math.round(bearing(pos, goal.ll)) });
      sent++;
      if (sent % 10 === 0) console.log(`  ${sent} titik terkirim · menuju "${goal.name}" (${Math.round(d)} m lagi)`);
    } catch (e) { console.error('  ! gagal kirim:', e.message); }
    pos = next;
    await sleep(INTERVAL);
  }
})();
