// Portal personel — dipakai halaman web personel DAN aplikasi mobile (Bearer token)
const router = require('express').Router();
const { query, tx } = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { emitToEvent, emitToAdmins, notify } = require('../realtime');
const { negotiate, busyWith, checkRate, LOCK_HIRE_SQL } = require('../negotiation');
const { photoUpload, publicPath, removeFile } = require('../upload');
const { INCIDENT_CATEGORIES } = require('./meta');
const { ah, bad, notFound, toInt, toNum, haversine } = require('../util');

router.use(requireAuth, requireRole('personnel'));
router.use((req, _res, next) => {
  if (!req.user.personnel_id) return next(bad('Akun ini belum terhubung ke data personel'));
  next();
});

const reportUpload = photoUpload('reports');
const attendanceUpload = photoUpload('attendance');
const TODAY = `(NOW() AT TIME ZONE 'Asia/Jakarta')::date`;

// ======================================================================
// Profil & sertifikat
// ======================================================================
router.get('/profile', ah(async (req, res) => {
  const id = req.user.personnel_id;
  const p = await query(
    `SELECT p.*, pc.name AS category_name, pc.color AS category_color, pc.icon AS category_icon, u.email
       FROM personnel p JOIN personnel_categories pc ON pc.code=p.category JOIN users u ON u.id=p.user_id WHERE p.id=$1`, [id]);
  const [certs, exps, stats, rating] = await Promise.all([
    query('SELECT * FROM personnel_certificates WHERE personnel_id=$1 ORDER BY year DESC', [id]),
    query('SELECT * FROM personnel_experiences WHERE personnel_id=$1 ORDER BY year_start DESC', [id]),
    query(`SELECT status, COUNT(*)::int AS n FROM hires WHERE personnel_id=$1 GROUP BY status`, [id]),
    query(`SELECT ROUND(AVG(rating)::numeric, 1)::float AS avg, COUNT(rating)::int AS n FROM hires WHERE personnel_id=$1`, [id]),
  ]);
  res.json({ ...p.rows[0], certificates: certs.rows, experiences: exps.rows,
    stats: Object.fromEntries(stats.rows.map((r) => [r.status, r.n])), rating: rating.rows[0] });
}));

router.get('/certificates', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT h.id AS hire_id, h.certificate_no, h.certificate_issued_at, h.rating, h.rating_comment,
            e.name AS event_name, e.start_at, e.end_at, u.organization AS client_org, u.name AS client_name
       FROM hires h JOIN events e ON e.id=h.event_id JOIN users u ON u.id=e.client_id
      WHERE h.personnel_id=$1 AND h.certificate_no IS NOT NULL ORDER BY h.certificate_issued_at DESC`, [req.user.personnel_id]);
  res.json(rows.map((r) => ({ ...r, url: `/sertifikat/${encodeURIComponent(r.certificate_no)}` })));
}));

// ======================================================================
// Tawaran / hiring + tawar-menawar
// ======================================================================
const HIRE_SELECT = `
  SELECT h.id, h.status, h.message, h.response_note, h.responded_at, h.created_at, h.post_feature_id,
         h.initiated_by, h.offered_rate, h.agreed_rate, h.turn, h.tracking_on, h.rating, h.rating_comment, h.certificate_no,
         e.id AS event_id, e.name AS event_name, e.description AS event_description, e.start_at, e.end_at,
         e.lat, e.lng, e.address, e.cover_photo, e.status AS event_status, e.size_code, e.attendance_radius_m,
         t.name AS type_name, t.icon AS type_icon, s.label AS size_label,
         u.name AS client_name, u.organization AS client_org, u.phone AS client_phone,
         f.name AS post_name, f.geometry AS post_geometry,
         (SELECT COUNT(*)::int FROM hires hh WHERE hh.event_id=e.id AND hh.status='accepted') AS team_size,
         (SELECT COALESCE(json_agg(o ORDER BY o.id), '[]'::json) FROM hire_offers o WHERE o.hire_id=h.id) AS offers
    FROM hires h JOIN events e ON e.id=h.event_id
    LEFT JOIN event_types t ON t.id=e.type_id
    LEFT JOIN event_sizes s ON s.code=e.size_code
    JOIN users u ON u.id=e.client_id
    LEFT JOIN map_features f ON f.id=h.post_feature_id`;

const hidePhone = (r) => { if (r.status !== 'accepted') r.client_phone = null; return r; };

router.get('/hires', ah(async (req, res) => {
  const params = [req.user.personnel_id];
  let extra = '';
  if (req.query.status) { params.push(req.query.status); extra = ` AND h.status=$2`; }
  const { rows } = await query(`${HIRE_SELECT} WHERE h.personnel_id=$1${extra} ORDER BY e.start_at DESC`, params);
  res.json(rows.map(hidePhone));
}));

router.get('/hires/:hid', ah(async (req, res) => {
  const { rows } = await query(`${HIRE_SELECT} WHERE h.id=$1 AND h.personnel_id=$2`, [toInt(req.params.hid), req.user.personnel_id]);
  if (!rows.length) throw notFound();
  const h = hidePhone(rows[0]);
  const [docs, features] = await Promise.all([
    query('SELECT id, original_name, file_path, mime_type FROM event_documents WHERE event_id=$1', [h.event_id]),
    query(`SELECT id, kind, name, category, color, description, geometry, props FROM map_features WHERE event_id=$1`, [h.event_id]),
  ]);
  const feats = features.rows.filter((f) => f.kind !== 'cctv' || h.status === 'accepted');
  res.json({ ...h, documents: ['cancelled', 'rejected'].includes(h.status) ? [] : docs.rows, features: feats });
}));

/** body: { action: 'accept'|'counter'|'reject', amount?, note? }  (kompatibel: { accept: true|false }) */
router.post('/hires/:hid/respond', ah(async (req, res) => {
  let action = req.body.action;
  if (!action && req.body.accept !== undefined) action = (req.body.accept === true || req.body.accept === 'true') ? 'accept' : 'reject';
  const out = await tx(async (db) => {
    const { rows } = await db.query(LOCK_HIRE_SQL, [toInt(req.params.hid)]);
    const h = rows[0];
    if (!h || h.personnel_id !== req.user.personnel_id) throw notFound();
    const status = await negotiate(db, h, { role: 'personnel', action, amount: req.body.amount, note: req.body.note, actorName: req.user.name });
    return { event_id: h.event_id, status };
  });
  emitToEvent(out.event_id, 'hire:changed', {});
  res.json({ ok: true, status: out.status });
}));

// ======================================================================
// Event terdekat + apply (saat tidak on duty)
// ======================================================================
router.get('/events/nearby', ah(async (req, res) => {
  const lat = toNum(req.query.lat), lng = toNum(req.query.lng);
  if (lat === null || lng === null) throw bad('Lokasi Anda (lat/lng) diperlukan');
  const radiusKm = Math.min(Math.max(toNum(req.query.radius_km, 50), 1), 500);
  const { rows } = await query(
    `SELECT * FROM (
       SELECT e.id, e.name, e.description, e.start_at, e.end_at, e.lat, e.lng, e.address, e.cover_photo, e.size_code,
              e.recruitment_note, t.name AS type_name, t.icon AS type_icon, s.label AS size_label,
              u.organization AS client_org, u.name AS client_name,
              (SELECT COUNT(*)::int FROM hires hh WHERE hh.event_id=e.id AND hh.status='accepted') AS team_size,
              (SELECT hh.status FROM hires hh WHERE hh.event_id=e.id AND hh.personnel_id=$3
                 AND hh.status IN ('pending','accepted') LIMIT 1) AS my_status,
              EXISTS (SELECT 1 FROM hires hx JOIN events ex ON ex.id=hx.event_id
                       WHERE hx.personnel_id=$3 AND hx.status='accepted' AND ex.status='aktif' AND ex.id<>e.id
                         AND ex.start_at < e.end_at AND ex.end_at > e.start_at) AS busy,
              6371 * 2 * ASIN(SQRT(POWER(SIN(RADIANS(e.lat - $1) / 2), 2) +
                COS(RADIANS($1)) * COS(RADIANS(e.lat)) * POWER(SIN(RADIANS(e.lng - $2) / 2), 2))) AS distance_km
         FROM events e LEFT JOIN event_types t ON t.id=e.type_id LEFT JOIN event_sizes s ON s.code=e.size_code
         JOIN users u ON u.id=e.client_id
        WHERE e.status='aktif' AND e.open_recruitment AND e.end_at > NOW()) x
      WHERE distance_km <= $4 ORDER BY distance_km, start_at LIMIT 50`,
    [lat, lng, req.user.personnel_id, radiusKm]);
  const me = await query('SELECT daily_rate FROM personnel WHERE id=$1', [req.user.personnel_id]);
  res.json({ my_daily_rate: me.rows[0].daily_rate, events: rows });
}));

router.get('/events/:eid/public', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT e.id, e.name, e.description, e.start_at, e.end_at, e.lat, e.lng, e.address, e.cover_photo, e.recruitment_note,
            t.name AS type_name, t.icon AS type_icon, s.label AS size_label, u.organization AS client_org, u.name AS client_name
       FROM events e LEFT JOIN event_types t ON t.id=e.type_id LEFT JOIN event_sizes s ON s.code=e.size_code
       JOIN users u ON u.id=e.client_id WHERE e.id=$1 AND e.status='aktif' AND e.open_recruitment`, [toInt(req.params.eid)]);
  if (!rows.length) throw notFound('Event tidak membuka rekrutmen');
  const f = await query(`SELECT id, kind, name, category, color, geometry, props FROM map_features
                          WHERE event_id=$1 AND kind IN ('pin','zone')`, [rows[0].id]);
  res.json({ ...rows[0], features: f.rows });
}));

router.post('/events/:eid/apply', ah(async (req, res) => {
  const rate = checkRate(req.body.rate);
  const note = (req.body.note || '').slice(0, 1000) || null;
  const out = await tx(async (db) => {
    const { rows } = await db.query(`SELECT * FROM events WHERE id=$1 AND status='aktif' AND open_recruitment AND end_at > NOW()`,
      [toInt(req.params.eid)]);
    const ev = rows[0];
    if (!ev) throw bad('Event tidak membuka rekrutmen');
    const busy = await busyWith(db, req.user.personnel_id, ev.id, ev.start_at, ev.end_at);
    if (busy) throw bad(`Jadwal bentrok dengan event "${busy}"`);
    const ins = await db.query(
      `INSERT INTO hires (event_id, personnel_id, client_id, message, initiated_by, offered_rate, turn)
       VALUES ($1,$2,$3,$4,'personnel',$5,'client') ON CONFLICT DO NOTHING RETURNING id`,
      [ev.id, req.user.personnel_id, ev.client_id, note, rate]);
    if (!ins.rows.length) throw bad('Anda sudah melamar / ditawari di event ini');
    await db.query(`INSERT INTO hire_offers (hire_id, by_role, action, amount, note) VALUES ($1,'personnel','offer',$2,$3)`,
      [ins.rows[0].id, rate, note]);
    await notify(ev.client_id, '📝 Lamaran personel baru',
      `${req.user.name} melamar di event "${ev.name}" dengan tarif Rp${rate.toLocaleString('id-ID')}/hari.`,
      `/client/event.html?id=${ev.id}&tab=personel`, db);
    return { id: ins.rows[0].id, event_id: ev.id };
  });
  emitToEvent(out.event_id, 'hire:changed', {});
  res.status(201).json(out);
}));

// ======================================================================
// On duty — satu endpoint untuk halaman khusus event di mobile
// ======================================================================
async function currentDuty(personnelId) {
  const { rows } = await query(
    `${HIRE_SELECT} WHERE h.personnel_id=$1 AND h.status='accepted' AND e.status='aktif'
        AND NOW() BETWEEN e.start_at - INTERVAL '3 hours' AND e.end_at + INTERVAL '2 hours'
      ORDER BY e.start_at LIMIT 1`, [personnelId]);
  return rows[0] || null;
}

async function requireDuty(req) {
  const d = await currentDuty(req.user.personnel_id);
  if (!d) throw bad('Anda sedang tidak bertugas (on duty) di event mana pun');
  return d;
}

router.get('/duty', ah(async (req, res) => {
  const h = await currentDuty(req.user.personnel_id);
  if (!h) return res.json({ on_duty: false });
  const [features, dispatches, tasks, reports, attendance, team, panics] = await Promise.all([
    query('SELECT id, kind, name, category, color, description, geometry, props FROM map_features WHERE event_id=$1 ORDER BY kind, id', [h.event_id]),
    query(`SELECT * FROM dispatches WHERE event_id=$1 AND personnel_id=$2 ORDER BY id DESC LIMIT 20`, [h.event_id, req.user.personnel_id]),
    query(`SELECT t.*, f.name AS feature_name, f.geometry AS feature_geometry FROM special_tasks t
             LEFT JOIN map_features f ON f.id=t.feature_id WHERE t.hire_id=$1 ORDER BY (t.status IN ('aktif','dikonfirmasi')) DESC, t.id DESC`, [h.id]),
    query(`SELECT * FROM incident_reports WHERE event_id=$1 AND personnel_id=$2 ORDER BY id DESC LIMIT 30`, [h.event_id, req.user.personnel_id]),
    query(`SELECT * FROM attendances WHERE hire_id=$1 AND work_date=${TODAY}`, [h.id]),
    query(`SELECT p.full_name, p.category, pc.icon, p.phone, f.name AS post_name FROM hires hh
             JOIN personnel p ON p.id=hh.personnel_id JOIN personnel_categories pc ON pc.code=p.category
             LEFT JOIN map_features f ON f.id=hh.post_feature_id
            WHERE hh.event_id=$1 AND hh.status='accepted' ORDER BY p.category, p.full_name`, [h.event_id]),
    query(`SELECT * FROM panic_alerts WHERE event_id=$1 AND personnel_id=$2 AND status='aktif' ORDER BY id DESC`, [h.event_id, req.user.personnel_id]),
  ]);
  res.json({
    on_duty: true, hire: hidePhone(h), features: features.rows, dispatches: dispatches.rows, tasks: tasks.rows,
    reports: reports.rows, attendance_today: attendance.rows[0] || null, team: team.rows, active_panics: panics.rows,
    incident_categories: INCIDENT_CATEGORIES,
  });
}));

// Peta event untuk personel yang sudah menerima (web)
router.get('/events/:eid/map', ah(async (req, res) => {
  const eid = toInt(req.params.eid);
  const h = await query(`${HIRE_SELECT} WHERE h.event_id=$1 AND h.personnel_id=$2 AND h.status='accepted'`,
    [eid, req.user.personnel_id]);
  if (!h.rows.length) throw notFound('Anda tidak bertugas di event ini');
  const [features, dispatches, team, tasks] = await Promise.all([
    query('SELECT id, kind, name, category, color, description, geometry, props FROM map_features WHERE event_id=$1', [eid]),
    query('SELECT * FROM dispatches WHERE event_id=$1 AND personnel_id=$2 ORDER BY id DESC LIMIT 30', [eid, req.user.personnel_id]),
    query(`SELECT p.full_name, p.category, pc.icon, f.name AS post_name FROM hires hh
             JOIN personnel p ON p.id=hh.personnel_id JOIN personnel_categories pc ON pc.code=p.category
             LEFT JOIN map_features f ON f.id=hh.post_feature_id
            WHERE hh.event_id=$1 AND hh.status='accepted' ORDER BY p.category, p.full_name`, [eid]),
    query(`SELECT t.*, f.name AS feature_name FROM special_tasks t LEFT JOIN map_features f ON f.id=t.feature_id
            WHERE t.hire_id=$1 ORDER BY t.id DESC`, [h.rows[0].id]),
  ]);
  res.json({ hire: hidePhone(h.rows[0]), features: features.rows, dispatches: dispatches.rows, team: team.rows, tasks: tasks.rows });
}));

// ======================================================================
// Perintah (dispatch)
// ======================================================================
router.get('/dispatches', ah(async (req, res) => {
  const active = req.query.active === '1';
  const { rows } = await query(
    `SELECT d.*, e.name AS event_name FROM dispatches d JOIN events e ON e.id=d.event_id
      WHERE d.personnel_id=$1 ${active ? `AND d.status NOT IN ('tiba','dibatalkan')` : ''}
      ORDER BY d.id DESC LIMIT 50`, [req.user.personnel_id]);
  res.json(rows);
}));

const NEXT_STATUS = { dikirim: ['diterima', 'menuju', 'tiba'], diterima: ['menuju', 'tiba'], menuju: ['tiba'] };

router.post('/dispatches/:did/status', ah(async (req, res) => {
  const status = req.body.status;
  const cur = await query(
    `SELECT d.*, e.client_id, e.name AS event_name FROM dispatches d JOIN events e ON e.id=d.event_id
      WHERE d.id=$1 AND d.personnel_id=$2`, [toInt(req.params.did), req.user.personnel_id]);
  const d = cur.rows[0];
  if (!d) throw notFound();
  if (!(NEXT_STATUS[d.status] || []).includes(status)) throw bad(`Status tidak dapat diubah dari "${d.status}" ke "${status}"`);
  const { rows } = await query('UPDATE dispatches SET status=$1, updated_at=NOW() WHERE id=$2 RETURNING *', [status, d.id]);
  const label = { diterima: 'menerima perintah', menuju: 'sedang menuju', tiba: 'telah TIBA di' }[status];
  await notify(d.client_id, `Update perintah: ${status.toUpperCase()}`,
    `${req.user.name} ${label} "${d.target_label}".`, `/client/event.html?id=${d.event_id}`);
  emitToEvent(d.event_id, 'dispatch:changed', { ...rows[0], full_name: req.user.name });
  res.json(rows[0]);
}));

// ======================================================================
// Tugas khusus
// ======================================================================
router.get('/tasks', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT t.*, e.name AS event_name, f.name AS feature_name, f.geometry AS feature_geometry
       FROM special_tasks t JOIN hires h ON h.id=t.hire_id JOIN events e ON e.id=t.event_id
       LEFT JOIN map_features f ON f.id=t.feature_id
      WHERE h.personnel_id=$1 ${req.query.event_id ? 'AND t.event_id=$2' : ''} ORDER BY t.id DESC`,
    req.query.event_id ? [req.user.personnel_id, toInt(req.query.event_id)] : [req.user.personnel_id]);
  res.json(rows);
}));

router.post('/tasks/:tid/status', ah(async (req, res) => {
  const status = req.body.status;
  if (!['dikonfirmasi', 'selesai'].includes(status)) throw bad('Status tidak valid');
  const { rows } = await query(
    `UPDATE special_tasks t SET status=$1, updated_at=NOW() FROM hires h
      WHERE t.id=$2 AND h.id=t.hire_id AND h.personnel_id=$3 AND t.status IN ('aktif','dikonfirmasi') RETURNING t.*, h.client_id`,
    [status, toInt(req.params.tid), req.user.personnel_id]);
  if (!rows.length) throw notFound('Tugas tidak ditemukan / sudah ditutup');
  await notify(rows[0].client_id, `Tugas khusus ${status}`, `${req.user.name}: "${rows[0].title}" → ${status}`,
    `/client/event.html?id=${rows[0].event_id}&tab=tugas`);
  emitToEvent(rows[0].event_id, 'task:changed', {});
  res.json(rows[0]);
}));

// ======================================================================
// Laporan kejadian
// ======================================================================
router.get('/reports', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT r.*, e.name AS event_name FROM incident_reports r JOIN events e ON e.id=r.event_id
      WHERE r.personnel_id=$1 ORDER BY r.id DESC LIMIT 100`, [req.user.personnel_id]);
  res.json(rows);
}));

router.post('/reports', reportUpload.array('photos', 5), ah(async (req, res) => {
  const files = req.files || [];
  try {
    const duty = await requireDuty(req);
    const category = INCIDENT_CATEGORIES.some((c) => c.code === req.body.category) ? req.body.category : null;
    if (!category) throw bad('Kategori kejadian wajib dipilih');
    const description = (req.body.description || '').trim();
    if (description.length < 5) throw bad('Deskripsi kejadian wajib diisi');
    const severity = ['rendah', 'sedang', 'tinggi'].includes(req.body.severity) ? req.body.severity : 'sedang';
    const lat = toNum(req.body.lat), lng = toNum(req.body.lng);
    const { rows } = await query(
      `INSERT INTO incident_reports (event_id, hire_id, personnel_id, category, severity, description, photos, lat, lng)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [duty.event_id, duty.id, req.user.personnel_id, category, severity, description.slice(0, 3000),
        files.map(publicPath), lat, lng]);
    const r = { ...rows[0], full_name: req.user.name };
    const cat = INCIDENT_CATEGORIES.find((c) => c.code === category);
    const ev = await query('SELECT client_id FROM events WHERE id=$1', [duty.event_id]);
    await notify(ev.rows[0].client_id, `${cat.icon} Laporan kejadian: ${cat.name}`,
      `${req.user.name}: ${description.slice(0, 120)}`, `/client/event.html?id=${duty.event_id}&tab=laporan`);
    emitToEvent(duty.event_id, 'report:new', r);
    emitToAdmins('report:new', { ...r, event_name: duty.event_name });
    res.status(201).json(r);
  } catch (e) {
    files.forEach((f) => removeFile(publicPath(f)));
    throw e;
  }
}));

// ======================================================================
// Panic button
// ======================================================================
router.post('/panic', ah(async (req, res) => {
  const duty = await requireDuty(req);
  const lat = toNum(req.body.lat), lng = toNum(req.body.lng);
  const { rows } = await query(
    `INSERT INTO panic_alerts (event_id, hire_id, personnel_id, lat, lng, note) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [duty.event_id, duty.id, req.user.personnel_id, lat ?? duty.lat, lng ?? duty.lng, (req.body.note || '').slice(0, 500) || null]);
  if (lat !== null && lng !== null) {
    await query('UPDATE personnel SET last_lat=$1, last_lng=$2, last_location_at=NOW() WHERE id=$3', [lat, lng, req.user.personnel_id]);
  }
  const p = await query('SELECT photo, phone FROM personnel WHERE id=$1', [req.user.personnel_id]);
  const alert = { ...rows[0], full_name: req.user.name, photo: p.rows[0].photo, phone: p.rows[0].phone, event_name: duty.event_name };
  const ev = await query('SELECT client_id FROM events WHERE id=$1', [duty.event_id]);
  await notify(ev.rows[0].client_id, '🚨 SINYAL DARURAT', `${req.user.name} menekan panic button di event "${duty.event_name}"!`,
    `/client/event.html?id=${duty.event_id}&tab=laporan`);
  const admins = await query(`SELECT id FROM users WHERE role='admin' AND is_active`);
  for (const a of admins.rows) await notify(a.id, '🚨 SINYAL DARURAT', `${req.user.name} — ${duty.event_name}`, '/admin/monitor.html');
  emitToEvent(duty.event_id, 'panic:new', alert);
  emitToAdmins('panic:new', alert);
  res.status(201).json(alert);
}));

// ======================================================================
// Live tracking
// ======================================================================
router.post('/tracking', ah(async (req, res) => {
  const duty = await requireDuty(req);
  const on = req.body.on === true || req.body.on === 'true';
  await query('UPDATE hires SET tracking_on=$1 WHERE id=$2', [on, duty.id]);
  const payload = { personnel_id: req.user.personnel_id, name: req.user.name, event_id: duty.event_id, tracking_on: on };
  emitToEvent(duty.event_id, 'personnel:tracking', payload);
  emitToAdmins('personnel:tracking', payload);
  res.json({ ok: true, tracking_on: on });
}));

/**
 * Kirim lokasi. Aplikasi mobile mengirim setiap kali personel bergerak ≥ 5 meter (distanceInterval: 5).
 * Body: { lat, lng, accuracy?, speed?, heading? }
 */
router.post('/location', ah(async (req, res) => {
  const lat = toNum(req.body.lat), lng = toNum(req.body.lng);
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw bad('Koordinat tidak valid');
  await query('UPDATE personnel SET last_lat=$1, last_lng=$2, last_location_at=NOW() WHERE id=$3', [lat, lng, req.user.personnel_id]);
  const { rows } = await query(
    `SELECT h.event_id, h.tracking_on FROM hires h JOIN events e ON e.id=h.event_id
      WHERE h.personnel_id=$1 AND h.status='accepted' AND e.status='aktif'
        AND NOW() BETWEEN e.start_at - INTERVAL '3 hours' AND e.end_at + INTERVAL '2 hours'`, [req.user.personnel_id]);
  const payload = { personnel_id: req.user.personnel_id, name: req.user.name, lat, lng,
    accuracy: toNum(req.body.accuracy), speed: toNum(req.body.speed), heading: toNum(req.body.heading), at: new Date().toISOString() };
  for (const r of rows) {
    await query(`INSERT INTO location_logs (personnel_id, event_id, lat, lng, accuracy, speed) VALUES ($1,$2,$3,$4,$5,$6)`,
      [req.user.personnel_id, r.event_id, lat, lng, payload.accuracy, payload.speed]);
    emitToEvent(r.event_id, 'personnel:location', { ...payload, event_id: r.event_id });
    emitToAdmins('personnel:location', { ...payload, event_id: r.event_id, tracking_on: r.tracking_on });
  }
  res.json({ ok: true, broadcast_to: rows.map((r) => r.event_id) });
}));

// ======================================================================
// Presensi harian (masuk & keluar) — hanya dalam radius event
// ======================================================================
async function attendanceCheck(req) {
  const duty = await requireDuty(req);
  const lat = toNum(req.body.lat), lng = toNum(req.body.lng), acc = toNum(req.body.accuracy, 0);
  if (lat === null || lng === null) throw bad('Lokasi GPS diperlukan untuk presensi');
  if (acc > 100) throw bad(`Akurasi GPS terlalu rendah (±${Math.round(acc)} m). Pindah ke area terbuka lalu coba lagi.`);
  const distance = Math.round(haversine(lat, lng, duty.lat, duty.lng));
  if (distance > duty.attendance_radius_m) {
    throw bad(`Anda berada ${distance} m dari lokasi event. Presensi hanya dapat dilakukan dalam radius ${duty.attendance_radius_m} m.`);
  }
  return { duty, lat, lng, distance };
}

router.get('/attendance', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT a.*, e.name AS event_name FROM attendances a JOIN events e ON e.id=a.event_id
      WHERE a.personnel_id=$1 ORDER BY a.work_date DESC LIMIT 60`, [req.user.personnel_id]);
  res.json(rows);
}));

router.post('/attendance/check-in', attendanceUpload.single('photo'), ah(async (req, res) => {
  try {
    const { duty, lat, lng, distance } = await attendanceCheck(req);
    const { rows } = await query(
      `INSERT INTO attendances (hire_id, event_id, personnel_id, work_date, check_in_at, check_in_lat, check_in_lng, check_in_distance_m, check_in_photo, note)
       VALUES ($1,$2,$3,${TODAY},NOW(),$4,$5,$6,$7,$8)
       ON CONFLICT (hire_id, work_date) DO NOTHING RETURNING *`,
      [duty.id, duty.event_id, req.user.personnel_id, lat, lng, distance, req.file ? publicPath(req.file) : null, req.body.note || null]);
    if (!rows.length) throw bad('Anda sudah presensi masuk hari ini');
    emitToEvent(duty.event_id, 'attendance:changed', { personnel_id: req.user.personnel_id, type: 'in' });
    res.status(201).json(rows[0]);
  } catch (e) { if (req.file) removeFile(publicPath(req.file)); throw e; }
}));

router.post('/attendance/check-out', attendanceUpload.single('photo'), ah(async (req, res) => {
  try {
    const { duty, lat, lng, distance } = await attendanceCheck(req);
    const { rows } = await query(
      `UPDATE attendances SET check_out_at=NOW(), check_out_lat=$1, check_out_lng=$2, check_out_distance_m=$3,
              check_out_photo=$4, note=COALESCE($5, note)
        WHERE hire_id=$6 AND work_date=${TODAY} AND check_in_at IS NOT NULL AND check_out_at IS NULL RETURNING *`,
      [lat, lng, distance, req.file ? publicPath(req.file) : null, req.body.note || null, duty.id]);
    if (!rows.length) throw bad('Belum presensi masuk hari ini, atau sudah presensi keluar');
    emitToEvent(duty.event_id, 'attendance:changed', { personnel_id: req.user.personnel_id, type: 'out' });
    res.json(rows[0]);
  } catch (e) { if (req.file) removeFile(publicPath(req.file)); throw e; }
}));

// ======================================================================
// Scan QR titik (checkpoint)
// ======================================================================
router.post('/checkpoints/scan', ah(async (req, res) => {
  const m = String(req.body.code || '').trim().match(/^SIAGAEVENT\|CP\|(\d+)\|([a-f0-9]{32})$/);
  if (!m) throw bad('QR tidak dikenali. Pastikan memindai QR titik SiagaEvent.');
  const [, eventId, token] = m;
  const f = await query(
    `SELECT f.id, f.name, f.category, f.geometry, f.event_id, e.name AS event_name, e.status
       FROM map_features f JOIN events e ON e.id=f.event_id WHERE f.qr_token=$1 AND f.event_id=$2 AND f.kind='pin'`,
    [token, toInt(eventId)]);
  const feat = f.rows[0];
  if (!feat) throw bad('QR titik tidak valid atau titik sudah dihapus');
  if (feat.status !== 'aktif') throw bad('Event sudah tidak aktif');
  const h = await query(`SELECT id FROM hires WHERE event_id=$1 AND personnel_id=$2 AND status='accepted'`,
    [feat.event_id, req.user.personnel_id]);
  if (!h.rows.length) throw bad('Anda tidak bertugas di event titik ini');
  const lat = toNum(req.body.lat), lng = toNum(req.body.lng);
  const distance = lat !== null && lng !== null
    ? Math.round(haversine(lat, lng, feat.geometry.coordinates[1], feat.geometry.coordinates[0])) : null;
  const { rows } = await query(
    `INSERT INTO checkpoint_scans (feature_id, event_id, hire_id, personnel_id, personnel_name, lat, lng, distance_m, note)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [feat.id, feat.event_id, h.rows[0].id, req.user.personnel_id, req.user.name, lat, lng, distance, (req.body.note || '').slice(0, 300) || null]);
  const scan = { ...rows[0], feature_name: feat.name, category: feat.category };
  emitToEvent(feat.event_id, 'checkpoint:scan', scan);
  emitToAdmins('checkpoint:scan', { ...scan, event_name: feat.event_name });
  res.status(201).json(scan);
}));

router.get('/checkpoints/scans', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT s.*, f.name AS feature_name, f.category FROM checkpoint_scans s JOIN map_features f ON f.id=s.feature_id
      WHERE s.personnel_id=$1 ${req.query.event_id ? 'AND s.event_id=$2' : ''} ORDER BY s.scanned_at DESC LIMIT 100`,
    req.query.event_id ? [req.user.personnel_id, toInt(req.query.event_id)] : [req.user.personnel_id]);
  res.json(rows);
}));

module.exports = router;
