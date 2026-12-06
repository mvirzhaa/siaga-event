/**
 * Data demo LENGKAP untuk satu personel: security01@siagaevent.id (Dedi Permana)
 * agar semua fitur web (client/admin) dan mobile bisa dicoba dari satu akun.
 *
 *   npm run demo:personel        -> isi ulang semua data demo personel ini (aman dijalankan berulang)
 *
 * Yang dibuat:
 *   - Event "Festival Kuliner Bogor" dibuat SEDANG BERLANGSUNG lagi (mulai 1 jam lalu, selesai 8 jam lagi)
 *     + live tracking aktif + jejak GPS (1 titik / ±5 m), presensi masuk, scan QR di beberapa pin,
 *     3 laporan kejadian (berfoto), 1 panic yang sudah ditangani, 4 tugas khusus, chat + riwayat panggilan.
 *   - 2 event SELESAI (Tabligh Akbar, Seminar Nasional) lengkap dengan pin, jejak untuk Putar Ulang Rute,
 *     presensi, scan QR, rating bintang + sertifikat.
 *   - 3 event baru untuk uji tawar-menawar & lamaran:
 *       Pentas Seni  -> tawaran client yang sedang dinegosiasikan (giliran personel menjawab)
 *       Bazar UMKM   -> rekrutmen terbuka, personel belum melamar (coba "Apply" di mobile)
 *       Jalan Sehat  -> lamaran personel menunggu jawaban client
 *   - Notifikasi (sebagian belum dibaca) untuk personel dan client.
 *
 * CATATAN: notifikasi akun security01 & client demo direset setiap dijalankan.
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { haversine } = require('../src/util');
const { generateDemoTracks } = require('./demo-tracks');

const PERSONNEL_EMAIL = 'security01@siagaevent.id';
const CLIENT_EMAIL = 'client@siagaevent.id';
const EXTRA_EVENTS = ['Seminar Nasional Teknologi 2026', 'Pentas Seni Mahasiswa UIKA', 'Bazar UMKM Kampus UIKA', 'Jalan Sehat Keluarga UIKA'];
const MY_TASKS = ['Patroli rute tenant tiap 30 menit', 'Jaga genset & panel listrik panggung', 'Jaga area VIP lounge'];
const REPORT_DIR = path.join(__dirname, '..', 'uploads', 'reports');

const MIN = 60e3, HOUR = 3600e3, DAY = 86400e3;
const ago = (ms) => new Date(Date.now() - ms);
const wibDate = (d) => new Date(new Date(d).getTime() + 7 * HOUR).toISOString().slice(0, 10);
const jitter = (m) => (Math.random() - 0.5) * 2 * (m / 111000);   // ± m meter dalam derajat

const PIN_COLOR = { pintu_masuk: '#16a34a', pos_keamanan: '#1d4ed8', pos_medis: '#dc2626', titik_kumpul: '#ca8a04', pos_tenant: '#ea580c' };

/** Foto laporan placeholder bergaya neon (SVG) — disimpan di uploads/reports */
function writeSvg(file, emoji, title, sub, color = '#00e5ff') {
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400"><defs><radialGradient id="g" cx="50%" cy="45%" r="70%">
<stop offset="0" stop-color="#0a2a3a"/><stop offset="1" stop-color="#02060d"/></radialGradient>
<filter id="f"><feGaussianBlur stdDeviation="5"/></filter></defs>
<rect width="640" height="400" fill="url(#g)"/>
<path d="M0 300H640M0 340H640M120 260V400M320 260V400M520 260V400" stroke="${color}" stroke-opacity=".25"/>
<rect x="14" y="14" width="612" height="372" rx="8" fill="none" stroke="${color}" stroke-width="6" filter="url(#f)" opacity=".8"/>
<rect x="14" y="14" width="612" height="372" rx="8" fill="none" stroke="${color}" stroke-width="2"/>
<text x="320" y="190" font-size="92" text-anchor="middle">${emoji}</text>
<text x="320" y="262" font-family="Arial,sans-serif" font-size="30" font-weight="700" fill="#fff" text-anchor="middle">${title}</text>
<text x="320" y="296" font-family="Arial,sans-serif" font-size="20" fill="${color}" text-anchor="middle">${sub}</text>
<text x="620" y="380" font-family="Arial,sans-serif" font-size="11" fill="#7aa" text-anchor="end">FOTO CONTOH · DATA DEMO</text></svg>`;
  fs.writeFileSync(path.join(REPORT_DIR, file), svg);
  return `/uploads/reports/${file}`;
}

async function seedDemoPersonnel(db) {
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const pUser = await one('SELECT id, name FROM users WHERE email=$1', [PERSONNEL_EMAIL]);
  const client = await one('SELECT id FROM users WHERE email=$1', [CLIENT_EMAIL]);
  if (!pUser || !client) throw new Error('Akun demo belum ada — jalankan "npm run db:reset" dulu');
  const person = await one('SELECT id, full_name, daily_rate FROM personnel WHERE user_id=$1', [pUser.id]);
  const evByName = async (name) => one('SELECT * FROM events WHERE name=$1', [name]);
  const e1 = await evByName('Konser Amal Kampus 2026');
  const e2 = await evByName('Festival Kuliner Bogor (Sedang Berlangsung)');
  const e3 = await evByName('Tabligh Akbar UIKA 2026');
  if (!e1 || !e2 || !e3) throw new Error('Event demo bawaan tidak ditemukan — jalankan "npm run db:reset"');
  const hireOf = async (eid) => (await one('SELECT * FROM hires WHERE event_id=$1 AND personnel_id=$2', [eid, person.id]));
  const typeId = async (name) => (await one('SELECT id FROM event_types WHERE name=$1', [name]) || await one('SELECT id FROM event_types ORDER BY id LIMIT 1')).id;
  const P = person.id;

  // ------------------------------------------------------------------ bersihkan data demo lama
  await db.query('DELETE FROM events WHERE name = ANY($1)', [EXTRA_EVENTS]);
  const hids = (await db.query('SELECT id FROM hires WHERE personnel_id=$1', [P])).rows.map((r) => r.id);
  await db.query('DELETE FROM chat_messages WHERE hire_id = ANY($1)', [hids]);
  await db.query('DELETE FROM call_logs WHERE hire_id = ANY($1)', [hids]);
  await db.query('DELETE FROM attendances WHERE personnel_id=$1', [P]);
  await db.query('DELETE FROM checkpoint_scans WHERE personnel_id=$1', [P]);
  await db.query('DELETE FROM incident_reports WHERE personnel_id=$1', [P]);
  await db.query('DELETE FROM panic_alerts WHERE personnel_id=$1', [P]);
  await db.query('DELETE FROM special_tasks WHERE title = ANY($1)', [MY_TASKS]);
  await db.query('DELETE FROM notifications WHERE user_id = ANY($1)', [[pUser.id, client.id]]);

  // ------------------------------------------------------------------ helpers
  const addPin = async (eid, ev, dLat, dLng, name, category) => (await one(
    `INSERT INTO map_features (event_id, kind, name, category, color, geometry, props) VALUES ($1,'pin',$2,$3,$4,$5,'{}') RETURNING id`,
    [eid, name, category, PIN_COLOR[category], { type: 'Point', coordinates: [ev.lng + dLng, ev.lat + dLat] }])).id;
  const pinsOf = async (eid) => (await db.query(
    `SELECT id, name, category, geometry FROM map_features WHERE event_id=$1 AND kind='pin' ORDER BY id`, [eid])).rows
    .map((f) => ({ id: f.id, name: f.name, category: f.category, lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] }));
  const newEvent = async (o) => one(
    `INSERT INTO events (client_id, name, description, start_at, end_at, lat, lng, address, type_id, size_code, token_cost, status,
                         open_recruitment, recruitment_note, attendance_radius_m)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0,$11,$12,$13,$14) RETURNING *`,
    [client.id, o.name, o.description, new Date(o.start), new Date(o.end), o.lat, o.lng, o.address, await typeId(o.type), o.size,
      o.status || 'aktif', o.open !== false, o.note || null, o.radius || 250]);
  const offer = (hireId, by, action, amount, note, at) => db.query(
    `INSERT INTO hire_offers (hire_id, by_role, action, amount, note, created_at) VALUES ($1,$2,$3,$4,$5,$6)`, [hireId, by, action, amount, note || null, at]);
  const notif = (uid, title, body, link, at, read) => db.query(
    `INSERT INTO notifications (user_id, title, body, link, created_at, read_at) VALUES ($1,$2,$3,$4,$5,$6)`, [uid, title, body, link, at, read ? at : null]);
  /** log GPS personel yang paling dekat dengan sebuah titik */
  const nearestLog = (eid, lat, lng) => one(
    `SELECT lat, lng, created_at FROM location_logs WHERE personnel_id=$1 AND event_id=$2
      ORDER BY (lat-$3)^2 + (lng-$4)^2 LIMIT 1`, [P, eid, lat, lng]);
  const scanPins = async (hireId, eid, pins, notBefore) => {
    let n = 0;
    for (const pin of pins) {
      const log = await nearestLog(eid, pin.lat, pin.lng);
      if (!log) continue;
      let at = new Date(log.created_at);
      if (notBefore && at < notBefore) at = new Date(notBefore.getTime() + 2 * MIN + n * 3 * MIN);
      const dist = Math.round(haversine(log.lat, log.lng, pin.lat, pin.lng));
      await db.query(
        `INSERT INTO checkpoint_scans (feature_id, event_id, hire_id, personnel_id, personnel_name, scanned_at, lat, lng, distance_m)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [pin.id, eid, hireId, P, person.full_name, at, log.lat, log.lng, dist]);
      n++;
    }
    return n;
  };
  const checkIn = async (hireId, ev, inAt, outAt) => {
    const near = await nearestLog(ev.id, ev.lat, ev.lng);
    const lat = near ? near.lat : ev.lat + jitter(40), lng = near ? near.lng : ev.lng + jitter(40);
    const d = Math.round(haversine(lat, lng, ev.lat, ev.lng));
    await db.query(
      `INSERT INTO attendances (hire_id, event_id, personnel_id, work_date, check_in_at, check_in_lat, check_in_lng, check_in_distance_m,
                                check_out_at, check_out_lat, check_out_lng, check_out_distance_m, note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [hireId, ev.id, P, wibDate(inAt), inAt, lat, lng, d, outAt || null, outAt ? lat : null, outAt ? lng : null, outAt ? d : null,
        outAt ? 'Selesai bertugas, area aman.' : null]);
  };

  // ------------------------------------------------------------------ 1. Event berlangsung (live)
  const now = Date.now();
  await db.query(`UPDATE events SET start_at=$1, end_at=$2, status='aktif' WHERE id=$3`, [new Date(now - HOUR), new Date(now + 8 * HOUR), e2.id]);
  e2.start_at = new Date(now - HOUR);
  const h2 = await hireOf(e2.id);
  await db.query('UPDATE hires SET tracking_on=TRUE WHERE id=$1', [h2.id]);
  const tracks2 = await generateDemoTracks(db, e2.id, { replace: true });
  const pins2 = await pinsOf(e2.id);
  const pin2 = (cat) => pins2.find((p) => p.category === cat) || pins2[0];
  const inAt = new Date(now - 65 * MIN);
  await checkIn(h2.id, e2, inAt, null);
  const scans2 = await scanPins(h2.id, e2.id, ['pintu_masuk', 'pos_keamanan', 'pos_medis', 'titik_kumpul'].map(pin2), inAt);

  const img1 = writeSvg('demo-antrean-gerbang.svg', '👥', 'Antrean padat gerbang', 'Gerbang Festival', '#ffb020');
  const img2 = writeSvg('demo-anak-hilang.svg', '🔎', 'Anak terpisah dari ortu', 'Pos Keamanan Utama', '#00e5ff');
  const img3 = writeSvg('demo-parkir-ambulans.svg', '🚗', 'Jalur ambulans tertutup', 'Parkir sisi samping', '#ff3b5c');
  const gate = pin2('pintu_masuk'), sec = pin2('pos_keamanan'), tenant = pin2('pos_tenant');
  const report = (cat, sev, desc, photo, pin, ageMin, status, note) => db.query(
    `INSERT INTO incident_reports (event_id, hire_id, personnel_id, category, severity, description, photos, lat, lng, status, handler_note, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12)`,
    [e2.id, h2.id, P, cat, sev, desc, [photo], pin.lat + jitter(8), pin.lng + jitter(8), status, note || null, ago(ageMin * MIN)]);
  await report('kerumunan', 'sedang', 'Antrean masuk di gerbang mulai memadat dan berdesakan. Butuh 2 personel tambahan untuk mengatur barisan.', img1, gate, 34, 'ditangani', 'Dua personel tambahan dikirim dari Pos Keamanan Utama.');
  await report('kehilangan', 'rendah', 'Anak laki-laki (±5 tahun, baju merah) terpisah dari orang tuanya, sudah diamankan di Pos Keamanan Utama.', img2, sec, 22, 'selesai', 'Sudah dipertemukan kembali dengan orang tuanya.');
  await report('lalu_lintas', 'rendah', 'Dua mobil parkir menutup jalur masuk ambulans di sisi samping festival. Mohon koordinasi dengan petugas parkir.', img3, gate, 6, 'baru');

  await db.query(
    `INSERT INTO panic_alerts (event_id, hire_id, personnel_id, lat, lng, note, status, handled_by, handled_note, handled_at, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,'ditangani',$7,$8,$9,$10)`,
    [e2.id, h2.id, P, tenant.lat + jitter(6), tenant.lng + jitter(6), 'Pengunjung mabuk mengganggu tenant, mohon bantuan segera.',
      client.id, 'Dua personel dikirim, situasi terkendali.', ago(23 * MIN), ago(27 * MIN)]);

  const task = (title, type, subject, desc, pin, status, startMs, endMs) => db.query(
    `INSERT INTO special_tasks (event_id, hire_id, title, task_type, subject_name, description, feature_id, start_at, end_at, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [e2.id, h2.id, title, type, subject, desc, pin.id, new Date(startMs), new Date(endMs), status]);
  await task(MY_TASKS[0], 'patroli', null, 'Patroli melingkar dari Pos Keamanan ke deretan tenant, lapor via aplikasi bila ada hal mencurigakan.', tenant, 'dikonfirmasi', now - 30 * MIN, now + 3 * HOUR);
  await task(MY_TASKS[1], 'jaga_objek', 'Genset 20 kVA', 'Pastikan genset dan panel listrik panggung tidak disentuh orang tak berwenang.', sec, 'selesai', now - 55 * MIN, now - 20 * MIN);
  await task(MY_TASKS[2], 'jaga_area', 'VIP Lounge', 'Jaga akses area VIP; hanya tamu bergelang emas yang boleh masuk.', pin2('titik_kumpul'), 'aktif', now + 20 * MIN, now + 2 * HOUR);

  // chat + panggilan (event berlangsung)
  const msg = (role, body, ageMin, o = {}) => db.query(
    `INSERT INTO chat_messages (hire_id, sender_user_id, sender_role, body, attachment, kind, meta, read_at, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [h2.id, role === 'client' ? client.id : pUser.id, role, body, o.attachment || null, o.kind || 'text', o.meta || null,
      o.unread ? null : ago((ageMin - 1) * MIN), ago(ageMin * MIN)]);
  await msg('client', 'Selamat siang Pak Dedi, terima kasih sudah hadir. Mohon cek kesiapan Pos Keamanan Utama.', 55);
  await msg('personnel', 'Siap, Pos Keamanan Utama sudah saya cek. Aman, radio HT berfungsi baik.', 52);
  await msg('client', 'Baik. Walikota diperkirakan tiba 30 menit lagi lewat Gerbang Festival, mohon jalur disterilkan.', 48);
  await msg('personnel', 'Siap, saya standby di gerbang.', 46);
  await msg('personnel', 'Posisi saya sekarang', 44, { kind: 'location', meta: { lat: gate.lat, lng: gate.lng } });
  await msg('personnel', 'Antrean mulai memadat di gerbang.', 34, { kind: 'image', attachment: img1 });
  await msg('client', 'Terima kasih laporannya, 2 personel tambahan segera ke gerbang.', 33);
  const callAt = ago(20 * MIN);
  await db.query(`INSERT INTO call_logs (call_uuid, hire_id, caller_user_id, callee_user_id, media, status, started_at, ended_at, created_at)
                  VALUES ($1,$2,$3,$4,'audio','ended',$5,$6,$5)`,
    [crypto.randomBytes(8).toString('hex'), h2.id, client.id, pUser.id, callAt, new Date(callAt.getTime() + 95e3)]);
  await msg('client', '📞 Panggilan suara · 1:35', 20, { kind: 'call', meta: { status: 'ended', duration: 95, media: 'audio' } });
  await msg('personnel', 'Situasi sudah terkendali, antrean kembali lancar.', 12);
  const missAt = ago(10 * MIN);
  await db.query(`INSERT INTO call_logs (call_uuid, hire_id, caller_user_id, callee_user_id, media, status, created_at)
                  VALUES ($1,$2,$3,$4,'video','missed',$5)`, [crypto.randomBytes(8).toString('hex'), h2.id, pUser.id, client.id, missAt]);
  await msg('personnel', '📞 Panggilan video tak terjawab', 10, { kind: 'call', meta: { status: 'missed', duration: 0, media: 'video' } });
  await msg('client', 'Mantap. Setelah ini mohon patroli area tenant ya.', 5, { unread: true });
  await msg('client', 'Ada tugas khusus baru untuk Anda, silakan cek tab Tugas.', 3, { unread: true });

  // chat singkat di event mendatang (Konser Amal)
  const h1 = await hireOf(e1.id);
  if (h1) {
    const m1 = (role, body, ageH) => db.query(
      `INSERT INTO chat_messages (hire_id, sender_user_id, sender_role, body, read_at, created_at) VALUES ($1,$2,$3,$4,$5,$5)`,
      [h1.id, role === 'client' ? client.id : pUser.id, role, body, ago(ageH * HOUR)]);
    await m1('client', 'Halo Pak Dedi, Konser Amal tanggal 13 Desember. Briefing 1 jam sebelum acara di Pos Keamanan 1.', 30);
    await m1('personnel', 'Siap, terima kasih infonya. Saya hadir sebelum jam briefing.', 29);
  }

  // ------------------------------------------------------------------ 2. Event selesai (Putar Ulang Rute + rating + sertifikat)
  // Tabligh Akbar: tambah pin lalu jejak, presensi, scan
  const h3 = await hireOf(e3.id);
  if (!(await pinsOf(e3.id)).length) {
    await addPin(e3.id, e3, -0.0004, -0.0006, 'Gerbang Masjid Kampus', 'pintu_masuk');
    await addPin(e3.id, e3, 0.0003, 0.0002, 'Pos Keamanan Aula', 'pos_keamanan');
    await addPin(e3.id, e3, -0.0001, 0.0008, 'Pos Medis', 'pos_medis');
    await addPin(e3.id, e3, 0.0008, -0.0005, 'Titik Kumpul Parkiran', 'titik_kumpul');
  }
  const pins3 = await pinsOf(e3.id);
  await db.query('UPDATE hires SET post_feature_id=$1 WHERE id=$2', [pins3.find((p) => p.category === 'pos_keamanan').id, h3.id]);
  await generateDemoTracks(db, e3.id, { replace: true });
  await checkIn(h3.id, e3, new Date(new Date(e3.start_at).getTime() - 12 * MIN), new Date(new Date(e3.end_at).getTime() + 10 * MIN));
  await scanPins(h3.id, e3.id, pins3, null);

  // Seminar Nasional: event selesai ke-2 (rating 4 → sertifikat)
  const sStart = now - 45 * DAY;
  const sem = await newEvent({ name: EXTRA_EVENTS[0], description: 'Seminar nasional teknologi — data demo.', start: sStart, end: sStart + 7 * HOUR,
    lat: -6.55843, lng: 106.78612, address: 'Auditorium UIKA, Kota Bogor, Jawa Barat', type: 'Seminar / Konferensi', size: 'sedang', status: 'selesai' });
  const semPins = [await addPin(sem.id, sem, -0.0003, -0.0005, 'Pintu Masuk Auditorium', 'pintu_masuk'),
    await addPin(sem.id, sem, 0.0004, 0.0003, 'Pos Keamanan Panggung', 'pos_keamanan'),
    await addPin(sem.id, sem, 0.0001, -0.0009, 'Pos Medis', 'pos_medis')];
  const semHire = await one(
    `INSERT INTO hires (event_id, personnel_id, client_id, status, message, post_feature_id, responded_at, initiated_by, offered_rate, agreed_rate,
                        rating, rating_comment, rated_at, certificate_no, certificate_issued_at, created_at)
     VALUES ($1,$2,$3,'accepted','Mohon bantuan pengamanan seminar.',$4,$5,'client',$6,$6,4,'Bertugas dengan baik dan tepat waktu.',$7,$8,$7,$9) RETURNING id`,
    [sem.id, P, client.id, semPins[1], new Date(sStart - 5 * DAY), person.daily_rate, new Date(sStart + 8 * HOUR),
      'SE/2026/00002/DEMO02', new Date(sStart - 6 * DAY)]);
  await offer(semHire.id, 'client', 'offer', person.daily_rate, null, new Date(sStart - 6 * DAY));
  await offer(semHire.id, 'personnel', 'accept', person.daily_rate, null, new Date(sStart - 5 * DAY));
  await generateDemoTracks(db, sem.id);
  await checkIn(semHire.id, sem, new Date(sStart - 15 * MIN), new Date(sStart + 7 * HOUR + 12 * MIN));
  await scanPins(semHire.id, sem.id, await pinsOf(sem.id), null);

  // ------------------------------------------------------------------ 3. Tawar-menawar & lamaran
  // (a) Pentas Seni: tawaran client yang sedang dinegosiasikan — giliran personel menjawab
  const t4 = now + 14 * DAY;
  const ps = await newEvent({ name: EXTRA_EVENTS[1], description: 'Pentas seni mahasiswa — data demo tawar-menawar.', start: t4, end: t4 + 10 * HOUR,
    lat: -6.59527, lng: 106.79982, address: 'Lapangan Sempur, Kota Bogor, Jawa Barat', type: 'Konser', size: 'sedang', note: 'Butuh 6 security, 1 tenaga medis' });
  await addPin(ps.id, ps, -0.0006, -0.0004, 'Gerbang Pentas', 'pintu_masuk');
  const psPost = await addPin(ps.id, ps, 0.0003, 0.0002, 'Pos Keamanan Panggung', 'pos_keamanan');
  await addPin(ps.id, ps, 0.0000, 0.0007, 'Pos Medis', 'pos_medis');
  const psHire = await one(
    `INSERT INTO hires (event_id, personnel_id, client_id, status, message, post_feature_id, initiated_by, offered_rate, turn, created_at)
     VALUES ($1,$2,$3,'pending','Kami butuh pengamanan area panggung. Mohon konfirmasi tarif.',$4,'client',325000,'personnel',$5) RETURNING id`,
    [ps.id, P, client.id, psPost, ago(3 * HOUR)]);
  await offer(psHire.id, 'client', 'offer', 300000, 'Tarif awal dari kami.', ago(3 * HOUR));
  await offer(psHire.id, 'personnel', 'counter', 350000, 'Mohon dinaikkan: durasi 10 jam dan acara malam hari.', ago(2 * HOUR));
  await offer(psHire.id, 'client', 'counter', 325000, 'Kami bisa 325 ribu + konsumsi dan transport.', ago(30 * MIN));

  // (b) Bazar UMKM: rekrutmen terbuka, belum melamar
  const t5 = now + 15 * DAY;
  const bz = await newEvent({ name: EXTRA_EVENTS[2], description: 'Bazar UMKM kampus — buka rekrutmen personel.', start: t5, end: t5 + 8 * HOUR,
    lat: -6.58792, lng: 106.80094, address: 'Taman Topi, Kota Bogor, Jawa Barat', type: 'Pameran / Expo', size: 'kecil',
    note: 'Butuh 3 security & 1 tenaga medis. Briefing 1 jam sebelum acara.', radius: 200 });
  await addPin(bz.id, bz, -0.0004, -0.0003, 'Gerbang Bazar', 'pintu_masuk');
  await addPin(bz.id, bz, 0.0003, 0.0003, 'Pos Keamanan', 'pos_keamanan');

  // (c) Jalan Sehat: lamaran personel menunggu jawaban client
  const t6 = now + 21 * DAY;
  const js = await newEvent({ name: EXTRA_EVENTS[3], description: 'Jalan sehat keluarga — data demo lamaran.', start: t6, end: t6 + 6 * HOUR,
    lat: -6.59781, lng: 106.79773, address: 'Kebun Raya Bogor, Kota Bogor, Jawa Barat', type: 'Olahraga', size: 'sedang', note: 'Butuh 4 security & 2 tenaga medis' });
  await addPin(js.id, js, -0.0005, -0.0005, 'Garis Start', 'pintu_masuk');
  await addPin(js.id, js, 0.0005, 0.0005, 'Pos Medis Finish', 'pos_medis');
  const jsHire = await one(
    `INSERT INTO hires (event_id, personnel_id, client_id, status, message, initiated_by, offered_rate, turn, created_at)
     VALUES ($1,$2,$3,'pending','Berpengalaman pengamanan event massa, siap bertugas.','personnel',$4,'client',$5) RETURNING id`,
    [js.id, P, client.id, person.daily_rate, ago(90 * MIN)]);
  await offer(jsHire.id, 'personnel', 'offer', person.daily_rate, 'Berpengalaman pengamanan event massa, siap bertugas.', ago(90 * MIN));

  // ------------------------------------------------------------------ 4. Notifikasi
  const rp = (n) => 'Rp' + Number(n).toLocaleString('id-ID');
  await notif(pUser.id, 'Anda mendapat rating ★★★★★', 'Selamat, sertifikat apresiasi Anda telah terbit! (event "Tabligh Akbar UIKA 2026")', '/personel/profil.html', ago(19 * DAY), true);
  await notif(pUser.id, 'Penempatan pos', 'Anda ditempatkan di "Pos Keamanan Utama" pada event "Festival Kuliner Bogor".', '/personel/', ago(80 * MIN), true);
  await notif(pUser.id, 'Tawaran balik', `Panitia Demo menawar ${rp(325000)}/hari untuk "${EXTRA_EVENTS[1]}". Giliran Anda menjawab.`, `/personel/?hire=${psHire.id}`, ago(30 * MIN), false);
  await notif(pUser.id, '🎯 Tugas khusus baru', `${MY_TASKS[2]} — VIP Lounge (event "Festival Kuliner Bogor")`, `/personel/tugas.html?event=${e2.id}`, ago(4 * MIN), false);
  await notif(client.id, '🚨 Sinyal darurat', `${person.full_name} menekan panic button di event "Festival Kuliner Bogor".`, `/client/event.html?id=${e2.id}`, ago(27 * MIN), true);
  await notif(client.id, '📝 Lamaran personel baru', `${person.full_name} melamar di event "${EXTRA_EVENTS[3]}" dengan tarif ${rp(person.daily_rate)}/hari.`, `/client/event.html?id=${js.id}&tab=personel`, ago(90 * MIN), false);
  await notif(client.id, 'Laporan kejadian baru', `${person.full_name}: Mobil parkir menutup jalur ambulans (event "Festival Kuliner Bogor").`, `/client/event.html?id=${e2.id}&tab=laporan`, ago(6 * MIN), false);

  return { tracks: tracks2, scans: scans2, events: { berlangsung: e2.id, selesai: [e3.id, sem.id], tawaran: ps.id, rekrutmen: bz.id, lamaran: js.id } };
}

module.exports = { seedDemoPersonnel };

if (require.main === module) {
  const { pool } = require('../src/db');
  (async () => {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const r = await seedDemoPersonnel(db);
      await db.query('COMMIT');
      console.log(`✓ Data demo personel diisi ulang (${r.tracks} titik jejak, ${r.scans} scan QR di event berlangsung)`);
      console.log('  Login: security01@siagaevent.id / personel123  |  client@siagaevent.id / client123');
      console.log('  Gerakkan posisi secara live: npm run demo:live');
    } catch (e) {
      await db.query('ROLLBACK').catch(() => {});
      console.error('Gagal:', e.message);
      process.exitCode = 1;
    } finally { db.release(); await pool.end(); }
  })();
}
