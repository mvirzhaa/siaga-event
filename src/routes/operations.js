// Katalog personel, hiring, penempatan pos, dan dispatch (sisi client)
const router = require('express').Router();
const { query, tx } = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { emitToEvent, emitToUser, notify } = require('../realtime');
const { computeRoute } = require('./geo');
const { ownedEvent } = require('./events');
const { negotiate, checkRate, LOCK_HIRE_SQL } = require('../negotiation');
const { photoUpload, publicPath } = require('../upload');
const { emitToAdmins } = require('../realtime');
const { TASK_TYPES } = require('./meta');
const crypto = require('crypto');
const { ah, bad, notFound, toInt, toNum, parseJSON, isHexColor, validGeometry, lineLength } = require('../util');

router.use(requireAuth);

// Kolom personel yang boleh dilihat client (tanpa NIK, catatan medis rinci, alamat lengkap)
const PUBLIC_COLS = `p.id, p.category, p.full_name, p.gender, p.birth_date, p.photo,
  p.education_level, p.education_institution, p.education_major, p.graduation_year,
  p.height_cm, p.weight_kg, p.blood_type, p.health_status, p.last_health_check,
  p.skills, p.languages, p.experience_years, p.scores, p.bio, p.daily_rate, p.status,
  pc.name AS category_name, pc.color AS category_color, pc.icon AS category_icon`;

// Personel sibuk = sudah accepted di event aktif lain yang waktunya bertabrakan
const BUSY_SQL = `EXISTS (
  SELECT 1 FROM hires hx JOIN events ex ON ex.id=hx.event_id
   WHERE hx.personnel_id=p.id AND hx.status='accepted' AND ex.status='aktif' AND ex.id<>$1
     AND ex.start_at < $3 AND ex.end_at > $2)`;

// ---------------- Katalog personel ----------------
router.get('/personnel', requireRole('client', 'admin'), ah(async (req, res) => {
  const eventId = toInt(req.query.event_id, 0);
  let start = new Date(0), end = new Date(0);
  if (eventId) {
    const ev = await ownedEvent(req, eventId);
    start = ev.start_at; end = ev.end_at;
  }
  const params = [eventId, start, end];
  const cond = [`p.status='aktif'`];
  if (req.query.category) { params.push(req.query.category); cond.push(`p.category=$${params.length}`); }
  if (req.query.q) {
    params.push(`%${req.query.q}%`);
    cond.push(`(p.full_name ILIKE $${params.length} OR array_to_string(p.skills, ' ') ILIKE $${params.length})`);
  }
  const { rows } = await query(
    `SELECT ${PUBLIC_COLS},
            ${BUSY_SQL} AS busy,
            (SELECT h.status FROM hires h WHERE h.event_id=$1 AND h.personnel_id=p.id
               AND h.status IN ('pending','accepted') LIMIT 1) AS hire_status,
            (SELECT COUNT(*)::int FROM personnel_certificates c WHERE c.personnel_id=p.id) AS cert_count
       FROM personnel p JOIN personnel_categories pc ON pc.code=p.category
      WHERE ${cond.join(' AND ')}
      ORDER BY p.category, p.full_name`, params);
  res.json(rows);
}));

router.get('/personnel/:pid', requireRole('client', 'admin'), ah(async (req, res) => {
  const id = toInt(req.params.pid);
  const { rows } = await query(
    `SELECT ${PUBLIC_COLS} FROM personnel p JOIN personnel_categories pc ON pc.code=p.category WHERE p.id=$1`, [id]);
  if (!rows.length) throw notFound('Personel tidak ditemukan');
  const [certs, exps, history] = await Promise.all([
    query('SELECT id, name, issuer, year, file_path FROM personnel_certificates WHERE personnel_id=$1 ORDER BY year DESC', [id]),
    query('SELECT * FROM personnel_experiences WHERE personnel_id=$1 ORDER BY year_start DESC', [id]),
    query(`SELECT COUNT(*)::int AS n FROM hires WHERE personnel_id=$1 AND status='accepted'`, [id]),
  ]);
  res.json({ ...rows[0], certificates: certs.rows, experiences: exps.rows, jobs_done: history.rows[0].n });
}));

// ---------------- Hiring ----------------
const HIRE_SELECT = `
  SELECT h.*, p.full_name, p.photo, p.category, p.phone, p.user_id AS personnel_user_id,
         p.last_lat, p.last_lng, p.last_location_at, p.daily_rate,
         (SELECT COALESCE(json_agg(o ORDER BY o.id), '[]'::json) FROM hire_offers o WHERE o.hire_id=h.id) AS offers,
         (SELECT COUNT(*)::int FROM special_tasks t WHERE t.hire_id=h.id AND t.status IN ('aktif','dikonfirmasi')) AS active_tasks,
         (SELECT row_to_json(a) FROM (SELECT check_in_at, check_out_at FROM attendances
            WHERE hire_id=h.id AND work_date=(NOW() AT TIME ZONE 'Asia/Jakarta')::date) a) AS today_attendance,
         pc.name AS category_name, pc.color AS category_color, pc.icon AS category_icon,
         f.name AS post_name, f.geometry AS post_geometry,
         (SELECT row_to_json(d) FROM (SELECT id, status, target_label, color, created_at FROM dispatches
            WHERE hire_id=h.id AND status NOT IN ('tiba','dibatalkan') ORDER BY id DESC LIMIT 1) d) AS active_dispatch
    FROM hires h
    JOIN personnel p ON p.id=h.personnel_id
    JOIN personnel_categories pc ON pc.code=p.category
    LEFT JOIN map_features f ON f.id=h.post_feature_id`;

router.get('/events/:id/hires', requireRole('client', 'admin'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  const { rows } = await query(`${HIRE_SELECT} WHERE h.event_id=$1 ORDER BY h.status, pc.name, p.full_name`, [ev.id]);
  // nomor HP personel hanya ditampilkan jika sudah menerima
  rows.forEach((r) => { if (r.status !== 'accepted') r.phone = null; });
  res.json(rows);
}));

router.post('/events/:id/hires', requireRole('client'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  if (ev.status !== 'aktif') throw bad('Event tidak aktif');
  if (new Date(ev.end_at) < new Date()) throw bad('Event sudah berakhir');
  const ids = (Array.isArray(req.body.personnel_ids) ? req.body.personnel_ids : [req.body.personnel_id])
    .map((x) => toInt(x)).filter(Boolean);
  if (!ids.length) throw bad('Pilih minimal satu personel');
  const message = (req.body.message || '').slice(0, 1000) || null;
  const customRate = req.body.offered_rate ? checkRate(req.body.offered_rate) : null;

  const result = { created: [], skipped: [] };
  await tx(async (db) => {
    for (const pid of ids) {
      const p = await db.query(
        `SELECT p.id, p.user_id, p.full_name, p.daily_rate, ${BUSY_SQL} AS busy FROM personnel p WHERE p.id=$4 AND p.status='aktif'`,
        [ev.id, ev.start_at, ev.end_at, pid]);
      if (!p.rows.length) { result.skipped.push({ id: pid, reason: 'Personel tidak ditemukan / nonaktif' }); continue; }
      if (p.rows[0].busy) { result.skipped.push({ id: pid, name: p.rows[0].full_name, reason: 'Sudah bertugas di event lain pada waktu yang sama' }); continue; }
      const rate = customRate || p.rows[0].daily_rate || 0;
      const ins = await db.query(
        `INSERT INTO hires (event_id, personnel_id, client_id, message, initiated_by, offered_rate, turn)
         VALUES ($1,$2,$3,$4,'client',$5,'personnel')
         ON CONFLICT DO NOTHING RETURNING id`, [ev.id, pid, req.user.id, message, rate]);
      if (!ins.rows.length) { result.skipped.push({ id: pid, name: p.rows[0].full_name, reason: 'Sudah diajukan sebelumnya' }); continue; }
      result.created.push(ins.rows[0].id);
      await db.query(`INSERT INTO hire_offers (hire_id, by_role, action, amount, note) VALUES ($1,'client','offer',$2,$3)`,
        [ins.rows[0].id, rate, message]);
      await notify(p.rows[0].user_id, 'Tawaran tugas baru',
        `${req.user.organization || req.user.name} ingin merekrut Anda untuk event "${ev.name}" — Rp${Number(rate).toLocaleString('id-ID')}/hari.`,
        `/personel/?hire=${ins.rows[0].id}`, db);
    }
  });
  emitToEvent(ev.id, 'hire:changed', {});
  res.status(201).json(result);
}));

router.delete('/events/:id/hires/:hid', requireRole('client', 'admin'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  const { rows } = await query(
    `UPDATE hires h SET status='cancelled' FROM personnel p
      WHERE h.id=$1 AND h.event_id=$2 AND p.id=h.personnel_id AND h.status IN ('pending','accepted')
      RETURNING p.user_id`, [toInt(req.params.hid), ev.id]);
  if (!rows.length) throw notFound('Data hiring tidak ditemukan');
  await query(`UPDATE dispatches SET status='dibatalkan', updated_at=NOW() WHERE hire_id=$1 AND status NOT IN ('tiba','dibatalkan')`,
    [toInt(req.params.hid)]);
  await notify(rows[0].user_id, 'Penugasan dibatalkan', `Client membatalkan penugasan Anda di event "${ev.name}".`, '/personel/');
  emitToEvent(ev.id, 'hire:changed', {});
  res.json({ ok: true });
}));

// Tempatkan personel ke pos (pin) yang sudah dibuat
router.put('/events/:id/hires/:hid/post', requireRole('client', 'admin'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  const postId = toInt(req.body.post_feature_id);
  if (postId) {
    const f = await query(`SELECT 1 FROM map_features WHERE id=$1 AND event_id=$2 AND kind='pin'`, [postId, ev.id]);
    if (!f.rows.length) throw bad('Pos tidak valid');
  }
  const { rows } = await query(
    `UPDATE hires SET post_feature_id=$1 WHERE id=$2 AND event_id=$3 AND status='accepted' RETURNING id, personnel_id`,
    [postId, toInt(req.params.hid), ev.id]);
  if (!rows.length) throw bad('Hanya personel yang sudah menerima yang dapat ditempatkan');
  const full = await query(`${HIRE_SELECT} WHERE h.id=$1`, [rows[0].id]);
  const h = full.rows[0];
  if (postId) {
    await notify(h.personnel_user_id, 'Penempatan pos', `Anda ditempatkan di "${h.post_name}" pada event "${ev.name}".`,
      `/personel/tugas.html?event=${ev.id}`);
  }
  emitToEvent(ev.id, 'hire:changed', {});
  res.json(h);
}));

// ---------------- Dispatch: perintahkan personel menuju titik ----------------
const DISPATCH_SELECT = `
  SELECT d.*, p.full_name, p.photo, p.category, pc.color AS category_color, pc.icon AS category_icon
    FROM dispatches d JOIN personnel p ON p.id=d.personnel_id
    JOIN personnel_categories pc ON pc.code=p.category`;

router.get('/events/:id/dispatches', requireRole('client', 'admin'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  const { rows } = await query(`${DISPATCH_SELECT} WHERE d.event_id=$1 ORDER BY d.id DESC LIMIT 200`, [ev.id]);
  res.json(rows);
}));

router.post('/events/:id/dispatches', requireRole('client'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  if (ev.status !== 'aktif') throw bad('Event tidak aktif');
  const hq = await query(`${HIRE_SELECT} WHERE h.id=$1 AND h.event_id=$2`, [toInt(req.body.hire_id), ev.id]);
  const hire = hq.rows[0];
  if (!hire || hire.status !== 'accepted') throw bad('Personel belum menerima tugas di event ini');

  // --- tujuan ---
  let target = null;
  const targetFeatureId = toInt(req.body.target_feature_id);
  if (targetFeatureId) {
    const f = await query(`SELECT * FROM map_features WHERE id=$1 AND event_id=$2`, [targetFeatureId, ev.id]);
    if (!f.rows.length) throw bad('Titik tujuan tidak valid');
    const g = f.rows[0].geometry;
    let lng, lat;
    if (g.type === 'Point') [lng, lat] = g.coordinates;
    else if (g.type === 'Polygon') { // pusat sederhana poligon
      const ring = g.coordinates[0];
      lng = ring.reduce((s, c) => s + c[0], 0) / ring.length;
      lat = ring.reduce((s, c) => s + c[1], 0) / ring.length;
    } else [lng, lat] = g.coordinates[g.coordinates.length - 1];
    target = { lat, lng, label: f.rows[0].name };
  } else {
    const lat = toNum(req.body.target_lat), lng = toNum(req.body.target_lng);
    if (lat === null || lng === null) throw bad('Tentukan titik tujuan');
    target = { lat, lng, label: (req.body.target_label || 'Titik di peta').slice(0, 150) };
  }

  // --- asal: lokasi terkini personel (< 30 menit) > pos penempatan > titik pusat event ---
  let origin;
  const fresh = hire.last_location_at && (Date.now() - new Date(hire.last_location_at)) < 30 * 60 * 1000;
  if (toNum(req.body.origin_lat) !== null && toNum(req.body.origin_lng) !== null) {
    origin = { lat: toNum(req.body.origin_lat), lng: toNum(req.body.origin_lng) };
  } else if (fresh && hire.last_lat !== null) origin = { lat: hire.last_lat, lng: hire.last_lng };
  else if (hire.post_geometry) origin = { lat: hire.post_geometry.coordinates[1], lng: hire.post_geometry.coordinates[0] };
  else origin = { lat: ev.lat, lng: ev.lng };

  // --- rute ---
  const mode = ['jalan', 'kendaraan', 'lurus', 'manual'].includes(req.body.route_mode) ? req.body.route_mode : 'jalan';
  let route;
  if (mode === 'manual') {
    const g = parseJSON(req.body.geometry, null);
    if (!validGeometry(g, 'LineString')) throw bad('Gambar rute manual minimal 2 titik');
    const d = lineLength(g.coordinates);
    route = { geometry: g, distance_m: Math.round(d), duration_s: Math.round(d / 1.3), mode: 'manual' };
    origin = { lat: g.coordinates[0][1], lng: g.coordinates[0][0] };
  } else {
    route = await computeRoute(origin, target, mode);
  }

  const color = isHexColor(req.body.color) ? req.body.color : '#dc2626';
  const priority = ['normal', 'tinggi', 'darurat'].includes(req.body.priority) ? req.body.priority : 'normal';
  const instruction = (req.body.instruction || '').slice(0, 1000) || null;

  const d = await tx(async (db) => {
    // perintah lama yang masih berjalan untuk personel ini dibatalkan
    await db.query(`UPDATE dispatches SET status='dibatalkan', updated_at=NOW() WHERE hire_id=$1 AND status NOT IN ('tiba','dibatalkan')`, [hire.id]);
    const { rows } = await db.query(
      `INSERT INTO dispatches (hire_id, event_id, personnel_id, target_feature_id, target_label, target_lat, target_lng,
          origin_lat, origin_lng, route_geometry, route_mode, distance_m, duration_s, color, instruction, priority)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
      [hire.id, ev.id, hire.personnel_id, targetFeatureId, target.label, target.lat, target.lng, origin.lat, origin.lng,
        route.geometry, route.mode, route.distance_m, route.duration_s, color, instruction, priority]);
    await notify(hire.personnel_user_id, priority === 'darurat' ? '🚨 PERINTAH DARURAT' : 'Perintah menuju titik',
      `Segera menuju "${target.label}" (${Math.round(route.distance_m)} m). ${instruction || ''}`.trim(),
      `/personel/tugas.html?event=${ev.id}&dispatch=${rows[0].id}`, db);
    return rows[0];
  });
  const full = await query(`${DISPATCH_SELECT} WHERE d.id=$1`, [d.id]);
  emitToEvent(ev.id, 'dispatch:changed', full.rows[0]);
  emitToUser(hire.personnel_user_id, 'dispatch:new', full.rows[0]);
  res.status(201).json({ ...full.rows[0], route_fallback: !!route.fallback });
}));

router.post('/events/:id/dispatches/:did/cancel', requireRole('client', 'admin'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  const { rows } = await query(
    `UPDATE dispatches SET status='dibatalkan', updated_at=NOW()
      WHERE id=$1 AND event_id=$2 AND status NOT IN ('tiba','dibatalkan') RETURNING *`,
    [toInt(req.params.did), ev.id]);
  if (!rows.length) throw notFound('Perintah tidak ditemukan / sudah selesai');
  const p = await query('SELECT user_id FROM personnel WHERE id=$1', [rows[0].personnel_id]);
  emitToEvent(ev.id, 'dispatch:changed', rows[0]);
  emitToUser(p.rows[0].user_id, 'dispatch:changed', rows[0]);
  res.json({ ok: true });
}));

// ---------------- Tawar-menawar (sisi client) ----------------
router.post('/events/:id/hires/:hid/negotiate', requireRole('client'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  const status = await tx(async (db) => {
    const { rows } = await db.query(LOCK_HIRE_SQL, [toInt(req.params.hid)]);
    const h = rows[0];
    if (!h || h.event_id !== ev.id) throw notFound('Penawaran tidak ditemukan');
    return negotiate(db, h, { role: 'client', action: req.body.action, amount: req.body.amount, note: req.body.note,
      actorName: req.user.organization || req.user.name });
  });
  emitToEvent(ev.id, 'hire:changed', {});
  res.json({ ok: true, status });
}));

// ---------------- Rating & sertifikat otomatis ----------------
router.post('/events/:id/hires/:hid/rate', requireRole('client'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  const rating = toInt(req.body.rating);
  if (!(rating >= 1 && rating <= 5)) throw bad('Rating harus 1 – 5 bintang');
  if (ev.status !== 'selesai' && new Date(ev.end_at) > new Date()) throw bad('Rating dapat diberikan setelah event selesai');
  const out = await tx(async (db) => {
    const { rows } = await db.query(
      `SELECT h.*, p.user_id AS personnel_user_id FROM hires h JOIN personnel p ON p.id=h.personnel_id
        WHERE h.id=$1 AND h.event_id=$2 AND h.status='accepted' FOR UPDATE OF h`, [toInt(req.params.hid), ev.id]);
    const h = rows[0];
    if (!h) throw notFound('Personel tidak bertugas di event ini');
    let certNo = h.certificate_no;
    if (rating >= 4 && !certNo) {
      certNo = `SE/${new Date().getFullYear()}/${String(h.id).padStart(5, '0')}/${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    }
    await db.query(
      `UPDATE hires SET rating=$1, rating_comment=$2, rated_at=NOW(), certificate_no=$3::varchar,
              certificate_issued_at=CASE WHEN $3::varchar IS NOT NULL AND certificate_issued_at IS NULL THEN NOW() ELSE certificate_issued_at END
        WHERE id=$4`, [rating, (req.body.comment || '').slice(0, 1000) || null, certNo, h.id]);
    await notify(h.personnel_user_id, `Anda mendapat rating ${'★'.repeat(rating)}`,
      `Penilaian dari ${req.user.organization || req.user.name} untuk event "${ev.name}".` +
        (certNo && !h.certificate_no ? ' Selamat, sertifikat apresiasi Anda telah terbit!' : ''),
      certNo ? `/sertifikat/${encodeURIComponent(certNo)}` : '/personel/profil.html', db);
    return { rating, certificate_no: certNo };
  });
  res.json(out);
}));

// ---------------- Tugas khusus ----------------
const taskUpload = photoUpload('tasks');
const TASK_SELECT = `SELECT t.*, p.full_name, p.photo, f.name AS feature_name, f.geometry AS feature_geometry
  FROM special_tasks t JOIN hires h ON h.id=t.hire_id JOIN personnel p ON p.id=h.personnel_id
  LEFT JOIN map_features f ON f.id=t.feature_id`;

router.get('/events/:id/tasks', requireRole('client', 'admin'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  const { rows } = await query(`${TASK_SELECT} WHERE t.event_id=$1 ORDER BY t.id DESC`, [ev.id]);
  res.json(rows);
}));

function readTask(body) {
  const title = (body.title || '').trim();
  if (!title) throw bad('Judul tugas wajib diisi');
  const type = TASK_TYPES.some((t) => t.code === body.task_type) ? body.task_type : 'lainnya';
  const start = body.start_at ? new Date(body.start_at) : null;
  const end = body.end_at ? new Date(body.end_at) : null;
  if (start && end && end <= start) throw bad('Waktu selesai tugas harus setelah waktu mulai');
  return { title: title.slice(0, 200), type, subject: (body.subject_name || '').slice(0, 150) || null,
    description: body.description || null, feature: toInt(body.feature_id), start, end };
}

router.post('/events/:id/tasks', requireRole('client'), taskUpload.single('subject_photo'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  const t = readTask(req.body);
  const h = await query(`SELECT h.id, p.user_id FROM hires h JOIN personnel p ON p.id=h.personnel_id
                          WHERE h.id=$1 AND h.event_id=$2 AND h.status='accepted'`, [toInt(req.body.hire_id), ev.id]);
  if (!h.rows.length) throw bad('Pilih personel yang sudah bertugas di event ini');
  if (t.feature) {
    const f = await query('SELECT 1 FROM map_features WHERE id=$1 AND event_id=$2', [t.feature, ev.id]);
    if (!f.rows.length) t.feature = null;
  }
  const { rows } = await query(
    `INSERT INTO special_tasks (event_id, hire_id, title, task_type, subject_name, subject_photo, description, feature_id, start_at, end_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [ev.id, h.rows[0].id, t.title, t.type, t.subject, req.file ? publicPath(req.file) : null, t.description, t.feature, t.start, t.end]);
  await notify(h.rows[0].user_id, '🎯 Tugas khusus baru', `${t.title}${t.subject ? ' — ' + t.subject : ''} (event "${ev.name}")`,
    `/personel/tugas.html?event=${ev.id}`);
  emitToUser(h.rows[0].user_id, 'task:changed', { event_id: ev.id });
  emitToEvent(ev.id, 'task:changed', {});
  res.status(201).json({ id: rows[0].id });
}));

router.put('/events/:id/tasks/:tid', requireRole('client'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  const status = req.body.status;
  if (!['aktif', 'selesai', 'dibatalkan'].includes(status)) throw bad('Status tidak valid');
  const { rows } = await query(
    `UPDATE special_tasks t SET status=$1, updated_at=NOW() FROM hires h, personnel p
      WHERE t.id=$2 AND t.event_id=$3 AND h.id=t.hire_id AND p.id=h.personnel_id RETURNING p.user_id, t.title`,
    [status, toInt(req.params.tid), ev.id]);
  if (!rows.length) throw notFound();
  if (status === 'dibatalkan') await notify(rows[0].user_id, 'Tugas khusus dibatalkan', rows[0].title, `/personel/tugas.html?event=${ev.id}`);
  emitToUser(rows[0].user_id, 'task:changed', { event_id: ev.id });
  emitToEvent(ev.id, 'task:changed', {});
  res.json({ ok: true });
}));

// ---------------- Laporan kejadian & panic (sisi client/admin) ----------------
router.get('/events/:id/reports', requireRole('client', 'admin'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  const { rows } = await query(
    `SELECT r.*, p.full_name, p.photo AS personnel_photo FROM incident_reports r JOIN personnel p ON p.id=r.personnel_id
      WHERE r.event_id=$1 ORDER BY r.id DESC`, [ev.id]);
  res.json(rows);
}));

router.put('/events/:id/reports/:rid', requireRole('client', 'admin'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  if (!['baru', 'ditangani', 'selesai'].includes(req.body.status)) throw bad('Status tidak valid');
  const { rows } = await query(
    `UPDATE incident_reports SET status=$1, handler_note=COALESCE($2, handler_note), updated_at=NOW()
      WHERE id=$3 AND event_id=$4 RETURNING *`, [req.body.status, req.body.note || null, toInt(req.params.rid), ev.id]);
  if (!rows.length) throw notFound();
  emitToEvent(ev.id, 'report:changed', rows[0]);
  emitToAdmins('report:changed', rows[0]);
  res.json(rows[0]);
}));

router.get('/events/:id/panics', requireRole('client', 'admin'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  const { rows } = await query(
    `SELECT a.*, p.full_name, p.photo, p.phone FROM panic_alerts a JOIN personnel p ON p.id=a.personnel_id
      WHERE a.event_id=$1 ORDER BY (a.status='aktif') DESC, a.id DESC LIMIT 100`, [ev.id]);
  res.json(rows);
}));

router.post('/events/:id/panics/:aid/handle', requireRole('client', 'admin'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  const { rows } = await query(
    `UPDATE panic_alerts SET status='ditangani', handled_by=$1, handled_at=NOW(), handled_note=$2
      WHERE id=$3 AND event_id=$4 AND status='aktif' RETURNING *`,
    [req.user.id, (req.body.note || '').slice(0, 500) || null, toInt(req.params.aid), ev.id]);
  if (!rows.length) throw notFound('Sinyal darurat tidak ditemukan / sudah ditangani');
  const p = await query('SELECT user_id FROM personnel WHERE id=$1', [rows[0].personnel_id]);
  await notify(p.rows[0].user_id, 'Sinyal darurat ditanggapi', `Bantuan sedang menuju lokasi Anda. ${req.body.note || ''}`.trim(), null);
  emitToUser(p.rows[0].user_id, 'panic:handled', rows[0]);
  emitToEvent(ev.id, 'panic:changed', rows[0]);
  emitToAdmins('panic:changed', rows[0]);
  res.json(rows[0]);
}));

// ---------------- Presensi & jejak tracking ----------------
router.get('/events/:id/attendance', requireRole('client', 'admin'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  const { rows } = await query(
    `SELECT a.*, p.full_name, p.photo, pc.icon AS category_icon, pc.name AS category_name
       FROM attendances a JOIN personnel p ON p.id=a.personnel_id JOIN personnel_categories pc ON pc.code=p.category
      WHERE a.event_id=$1 ORDER BY a.work_date DESC, p.full_name`, [ev.id]);
  res.json({ radius_m: ev.attendance_radius_m, center: { lat: ev.lat, lng: ev.lng }, rows });
}));

router.get('/events/:id/tracks', requireRole('client', 'admin'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  const hours = Math.min(Math.max(toInt(req.query.hours, 3), 1), 48);
  const { rows } = await query(
    `SELECT l.personnel_id, json_agg(json_build_array(l.lng, l.lat) ORDER BY l.created_at) AS coords
       FROM location_logs l WHERE l.event_id=$1 AND l.created_at > NOW() - ($2 || ' hours')::interval
      GROUP BY l.personnel_id`, [ev.id, String(hours)]);
  res.json(rows);
}));

/**
 * Data putar ulang (replay) pergerakan personel.
 * Query: from, to (ISO, opsional), personnel=1,2,3 (opsional)
 * Titik dikirim ringkas: [waktu_ms, lat, lng, kecepatan_m/s, akurasi_m]
 */
const MAX_POINTS_PER_PERSON = 8000;
router.get('/events/:id/playback', requireRole('client', 'admin'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  // rentang bawaan = rentang data jejak yang ada (±5 menit), dibatasi jendela tugas event
  let defFrom = new Date(new Date(ev.start_at).getTime() - 3 * 3600e3);
  let defTo = new Date(Math.min(Date.now(), new Date(ev.end_at).getTime() + 2 * 3600e3));
  const ext = await query('SELECT MIN(created_at) AS a, MAX(created_at) AS b FROM location_logs WHERE event_id=$1', [ev.id]);
  if (ext.rows[0].a) {
    defFrom = new Date(Math.max(defFrom.getTime(), new Date(ext.rows[0].a).getTime() - 5 * 60e3));
    defTo = new Date(Math.max(defFrom.getTime() + 60e3, Math.min(Date.now(), new Date(ext.rows[0].b).getTime() + 5 * 60e3)));
  }
  const from = req.query.from ? new Date(req.query.from) : defFrom;
  const to = req.query.to ? new Date(req.query.to) : defTo;
  if (isNaN(from) || isNaN(to) || to <= from) throw bad('Rentang waktu tidak valid');
  if (to - from > 7 * 86400e3) throw bad('Rentang waktu maksimal 7 hari');
  const ids = String(req.query.personnel || '').split(',').map((x) => toInt(x)).filter(Boolean);

  const people = await query(
    `SELECT DISTINCT ON (p.id) p.id AS personnel_id, p.full_name, p.photo, p.category,
            pc.name AS category_name, pc.icon AS category_icon, pc.color AS category_color, f.name AS post_name
       FROM hires h JOIN personnel p ON p.id=h.personnel_id JOIN personnel_categories pc ON pc.code=p.category
       LEFT JOIN map_features f ON f.id=h.post_feature_id
      WHERE h.event_id=$1 AND h.status IN ('accepted','cancelled') ORDER BY p.id`, [ev.id]);
  const wanted = people.rows.filter((p) => !ids.length || ids.includes(p.personnel_id));
  const pid = wanted.map((p) => p.personnel_id);

  const [logs, scans, reports, panics, att, disp] = await Promise.all([
    query(`SELECT personnel_id, (EXTRACT(EPOCH FROM created_at) * 1000)::bigint AS t, lat, lng, speed, accuracy
             FROM location_logs WHERE event_id=$1 AND personnel_id = ANY($2) AND created_at BETWEEN $3 AND $4
            ORDER BY personnel_id, created_at`, [ev.id, pid, from, to]),
    query(`SELECT s.personnel_id, s.scanned_at AS t, s.lat, s.lng, f.name AS label FROM checkpoint_scans s
             JOIN map_features f ON f.id=s.feature_id WHERE s.event_id=$1 AND s.personnel_id = ANY($2) AND s.scanned_at BETWEEN $3 AND $4`,
    [ev.id, pid, from, to]),
    query(`SELECT personnel_id, created_at AS t, lat, lng, category AS label, severity FROM incident_reports
            WHERE event_id=$1 AND personnel_id = ANY($2) AND created_at BETWEEN $3 AND $4`, [ev.id, pid, from, to]),
    query(`SELECT personnel_id, created_at AS t, lat, lng FROM panic_alerts
            WHERE event_id=$1 AND personnel_id = ANY($2) AND created_at BETWEEN $3 AND $4`, [ev.id, pid, from, to]),
    query(`SELECT personnel_id, check_in_at, check_in_lat, check_in_lng, check_out_at, check_out_lat, check_out_lng
             FROM attendances WHERE event_id=$1 AND personnel_id = ANY($2)`, [ev.id, pid]),
    query(`SELECT personnel_id, created_at AS t, target_lat AS lat, target_lng AS lng, target_label AS label, status
             FROM dispatches WHERE event_id=$1 AND personnel_id = ANY($2) AND created_at BETWEEN $3 AND $4`, [ev.id, pid, from, to]),
  ]);

  // kelompokkan titik per personel, perkecil bila terlalu banyak
  const byPerson = new Map(pid.map((id) => [id, []]));
  for (const r of logs.rows) {
    byPerson.get(r.personnel_id).push([Number(r.t), r.lat, r.lng, r.speed == null ? null : Math.round(r.speed * 10) / 10,
      r.accuracy == null ? null : Math.round(r.accuracy)]);
  }
  let downsampled = false;
  for (const [id, pts] of byPerson) {
    if (pts.length > MAX_POINTS_PER_PERSON) {
      const k = Math.ceil(pts.length / MAX_POINTS_PER_PERSON);
      byPerson.set(id, pts.filter((_, i) => i % k === 0 || i === pts.length - 1));
      downsampled = true;
    }
  }

  const ms = (d) => new Date(d).getTime();
  const inRange = (d) => d && ms(d) >= from.getTime() && ms(d) <= to.getTime();
  const events = [
    ...scans.rows.map((x) => ({ t: ms(x.t), type: 'scan', personnel_id: x.personnel_id, label: `Scan QR: ${x.label}`, lat: x.lat, lng: x.lng })),
    ...reports.rows.map((x) => ({ t: ms(x.t), type: 'report', personnel_id: x.personnel_id, label: `Laporan: ${x.label} (${x.severity})`, lat: x.lat, lng: x.lng })),
    ...panics.rows.map((x) => ({ t: ms(x.t), type: 'panic', personnel_id: x.personnel_id, label: 'PANIC BUTTON', lat: x.lat, lng: x.lng })),
    ...disp.rows.map((x) => ({ t: ms(x.t), type: 'dispatch', personnel_id: x.personnel_id, label: `Perintah ke ${x.label} (${x.status})`, lat: x.lat, lng: x.lng })),
    ...att.rows.flatMap((a) => [
      inRange(a.check_in_at) ? { t: ms(a.check_in_at), type: 'checkin', personnel_id: a.personnel_id, label: 'Presensi masuk', lat: a.check_in_lat, lng: a.check_in_lng } : null,
      inRange(a.check_out_at) ? { t: ms(a.check_out_at), type: 'checkout', personnel_id: a.personnel_id, label: 'Presensi keluar', lat: a.check_out_lat, lng: a.check_out_lng } : null,
    ].filter(Boolean)),
  ].sort((a, b) => a.t - b.t);

  res.json({
    event: { id: ev.id, name: ev.name, start_at: ev.start_at, end_at: ev.end_at, lat: ev.lat, lng: ev.lng },
    range: { from: from.getTime(), to: to.getTime() },
    downsampled,
    personnel: people.rows.map((p) => ({ ...p, selected: pid.includes(p.personnel_id), points: byPerson.get(p.personnel_id) || [] })),
    events,
  });
}));

module.exports = router;
