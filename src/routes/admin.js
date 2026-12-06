// Panel admin: personel, client, top up, master data
const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { query, tx } = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { changeCredit } = require('../credits');
const { personnelUpload, publicPath, removeFile } = require('../upload');
const { notify } = require('../realtime');
const { SCORE_AXES } = require('./meta');
const { ah, bad, notFound, toInt, parseJSON } = require('../util');
const { normalizeCode, generateCode } = require('../vouchers');

router.use(requireAuth, requireRole('admin'));

// ---------------- Dashboard ----------------
router.get('/stats', ah(async (_req, res) => {
  const q = (sql) => query(sql).then((r) => r.rows);
  const [counts, perCat, pendingTopups, recentEvents, tokenFlow] = await Promise.all([
    q(`SELECT (SELECT COUNT(*) FROM users WHERE role='client')::int AS clients,
              (SELECT COUNT(*) FROM personnel)::int AS personnel,
              (SELECT COUNT(*) FROM events)::int AS events,
              (SELECT COUNT(*) FROM events WHERE status='aktif' AND end_at > NOW())::int AS active_events,
              (SELECT COUNT(*) FROM hires WHERE status='accepted')::int AS hires_accepted,
              (SELECT COALESCE(SUM(price),0) FROM topups WHERE status='paid')::bigint AS revenue`),
    q(`SELECT pc.code, pc.name, pc.icon, pc.color, COUNT(p.id)::int AS n
         FROM personnel_categories pc LEFT JOIN personnel p ON p.category=pc.code GROUP BY pc.code ORDER BY pc.name`),
    q(`SELECT COUNT(*)::int AS n FROM topups WHERE status='pending'`),
    q(`SELECT e.id, e.name, e.start_at, e.size_code, e.status, u.name AS client_name FROM events e
         JOIN users u ON u.id=e.client_id ORDER BY e.created_at DESC LIMIT 8`),
    q(`SELECT type, SUM(amount)::int AS total FROM credit_transactions GROUP BY type`),
  ]);
  res.json({ ...counts[0], per_category: perCat, pending_topups: pendingTopups[0].n, recent_events: recentEvents, token_flow: tokenFlow });
}));

// ---------------- Monitoring live ----------------
router.get('/monitor', ah(async (_req, res) => {
  const [duty, panics, reports, events] = await Promise.all([
    query(`SELECT h.id AS hire_id, h.tracking_on, h.event_id, e.name AS event_name, p.id AS personnel_id, p.full_name, p.photo,
                  p.phone, p.category, pc.icon AS category_icon, pc.color AS category_color, pc.name AS category_name,
                  p.last_lat, p.last_lng, p.last_location_at, f.name AS post_name,
                  (SELECT row_to_json(a) FROM (SELECT check_in_at, check_out_at FROM attendances
                     WHERE hire_id=h.id AND work_date=(NOW() AT TIME ZONE 'Asia/Jakarta')::date) a) AS today_attendance
             FROM hires h JOIN events e ON e.id=h.event_id JOIN personnel p ON p.id=h.personnel_id
             JOIN personnel_categories pc ON pc.code=p.category LEFT JOIN map_features f ON f.id=h.post_feature_id
            WHERE h.status='accepted' AND e.status='aktif'
              AND NOW() BETWEEN e.start_at - INTERVAL '3 hours' AND e.end_at + INTERVAL '2 hours'
            ORDER BY e.name, p.full_name`),
    query(`SELECT a.*, p.full_name, p.photo, p.phone, e.name AS event_name FROM panic_alerts a
             JOIN personnel p ON p.id=a.personnel_id JOIN events e ON e.id=a.event_id
            WHERE a.status='aktif' OR a.created_at > NOW() - INTERVAL '24 hours' ORDER BY (a.status='aktif') DESC, a.id DESC LIMIT 50`),
    query(`SELECT r.*, p.full_name, e.name AS event_name FROM incident_reports r
             JOIN personnel p ON p.id=r.personnel_id JOIN events e ON e.id=r.event_id
            WHERE r.created_at > NOW() - INTERVAL '48 hours' ORDER BY r.id DESC LIMIT 100`),
    query(`SELECT e.id, e.name, e.lat, e.lng, e.attendance_radius_m, e.start_at, e.end_at, u.organization AS client_org
             FROM events e JOIN users u ON u.id=e.client_id
            WHERE e.status='aktif' AND NOW() BETWEEN e.start_at - INTERVAL '3 hours' AND e.end_at + INTERVAL '2 hours'`),
  ]);
  res.json({ on_duty: duty.rows, panics: panics.rows, reports: reports.rows, events: events.rows });
}));

router.get('/events', ah(async (_req, res) => {
  const { rows } = await query(
    `SELECT e.*, u.name AS client_name, u.organization AS client_org, s.label AS size_label, t.name AS type_name,
            (SELECT v.code FROM vouchers v WHERE v.id=e.voucher_id) AS voucher_code,
            (SELECT COUNT(*)::int FROM hires h WHERE h.event_id=e.id AND h.status='accepted') AS personnel_count,
            (SELECT COUNT(*)::int FROM incident_reports r WHERE r.event_id=e.id) AS report_count
       FROM events e JOIN users u ON u.id=e.client_id LEFT JOIN event_sizes s ON s.code=e.size_code
       LEFT JOIN event_types t ON t.id=e.type_id ORDER BY e.start_at DESC`);
  res.json(rows);
}));

// ---------------- Personel ----------------
router.get('/personnel', ah(async (req, res) => {
  const params = [];
  const cond = ['TRUE'];
  if (req.query.category) { params.push(req.query.category); cond.push(`p.category=$${params.length}`); }
  if (req.query.q) { params.push(`%${req.query.q}%`); cond.push(`(p.full_name ILIKE $${params.length} OR u.email ILIKE $${params.length})`); }
  const { rows } = await query(
    `SELECT p.id, p.full_name, p.category, p.photo, p.gender, p.phone, p.status, p.experience_years, p.scores,
            p.health_status, u.email, pc.name AS category_name, pc.icon AS category_icon, pc.color AS category_color,
            (SELECT COUNT(*)::int FROM hires h WHERE h.personnel_id=p.id AND h.status='accepted') AS jobs
       FROM personnel p JOIN users u ON u.id=p.user_id JOIN personnel_categories pc ON pc.code=p.category
      WHERE ${cond.join(' AND ')} ORDER BY p.category, p.full_name`, params);
  res.json(rows);
}));

router.get('/personnel/:id', ah(async (req, res) => {
  const id = toInt(req.params.id);
  const p = await query(`SELECT p.*, u.email FROM personnel p JOIN users u ON u.id=p.user_id WHERE p.id=$1`, [id]);
  if (!p.rows.length) throw notFound();
  const [c, e] = await Promise.all([
    query('SELECT * FROM personnel_certificates WHERE personnel_id=$1 ORDER BY id', [id]),
    query('SELECT * FROM personnel_experiences WHERE personnel_id=$1 ORDER BY id', [id]),
  ]);
  res.json({ ...p.rows[0], certificates: c.rows, experiences: e.rows });
}));

const personnelFiles = personnelUpload.fields([{ name: 'photo', maxCount: 1 }, { name: 'cert_files', maxCount: 20 }]);

/** Validasi kelengkapan data personel (semua wajib, kecuali catatan) */
function readPersonnel(body, files, isCreate, existingPhoto) {
  const req = (v, label) => {
    if (v === undefined || v === null || String(v).trim() === '') throw bad(`${label} wajib diisi`);
    return typeof v === 'string' ? v.trim() : v;
  };
  const d = {
    category: req(body.category, 'Kategori'),
    full_name: req(body.full_name, 'Nama lengkap'),
    nik: req(body.nik, 'NIK'),
    gender: req(body.gender, 'Jenis kelamin'),
    birth_place: req(body.birth_place, 'Tempat lahir'),
    birth_date: req(body.birth_date, 'Tanggal lahir'),
    phone: req(body.phone, 'No. HP'),
    address: req(body.address, 'Alamat'),
    education_level: req(body.education_level, 'Jenjang pendidikan'),
    education_institution: req(body.education_institution, 'Institusi pendidikan'),
    education_major: (body.education_major || '').trim() || null,
    graduation_year: toInt(req(body.graduation_year, 'Tahun lulus')),
    height_cm: toInt(req(body.height_cm, 'Tinggi badan')),
    weight_kg: toInt(req(body.weight_kg, 'Berat badan')),
    blood_type: req(body.blood_type, 'Golongan darah'),
    health_status: req(body.health_status, 'Status kesehatan'),
    medical_notes: (body.medical_notes || '').trim() || null,
    last_health_check: req(body.last_health_check, 'Tanggal cek kesehatan terakhir'),
    experience_years: toInt(req(body.experience_years, 'Lama pengalaman'), 0),
    bio: (body.bio || '').trim() || null,
    daily_rate: toInt(body.daily_rate, 0),
    status: body.status === 'nonaktif' ? 'nonaktif' : 'aktif',
  };
  if (!['L', 'P'].includes(d.gender)) throw bad('Jenis kelamin tidak valid');
  if (!/^\d{16}$/.test(d.nik)) throw bad('NIK harus 16 digit angka');
  if (!(d.height_cm >= 120 && d.height_cm <= 230)) throw bad('Tinggi badan 120–230 cm');
  if (!(d.weight_kg >= 30 && d.weight_kg <= 200)) throw bad('Berat badan 30–200 kg');

  d.skills = (parseJSON(body.skills, []) || []).map((s) => String(s).trim()).filter(Boolean).slice(0, 30);
  if (!d.skills.length) throw bad('Minimal 1 keahlian');
  d.languages = (parseJSON(body.languages, []) || [])
    .filter((l) => l && l.lang).map((l) => ({ lang: String(l.lang).slice(0, 40), level: String(l.level || 'Dasar').slice(0, 20) }));
  if (!d.languages.length) throw bad('Minimal 1 kemampuan bahasa');

  const scores = parseJSON(body.scores, {}) || {};
  d.scores = {};
  for (const ax of SCORE_AXES) {
    const v = toInt(scores[ax.key]);
    if (v === null || v < 0 || v > 100) throw bad(`Skor "${ax.label}" wajib 0–100`);
    d.scores[ax.key] = v;
  }

  const certFiles = (files && files.cert_files) || [];
  d.certificates = (parseJSON(body.certificates, []) || []).filter((c) => c && c.name).map((c) => {
    let file_path = typeof c.file_path === 'string' && c.file_path.startsWith('/uploads/personnel/') ? c.file_path : null;
    const idx = toInt(c.file_index);
    if (idx !== null && certFiles[idx]) file_path = publicPath(certFiles[idx]);
    return { name: String(c.name).slice(0, 200), issuer: c.issuer || null, year: toInt(c.year), file_path };
  });
  if (!d.certificates.length) throw bad('Minimal 1 sertifikat');

  d.experiences = (parseJSON(body.experiences, []) || []).filter((x) => x && x.title).map((x) => ({
    title: String(x.title).slice(0, 200), organization: x.organization || null,
    year_start: toInt(x.year_start), year_end: toInt(x.year_end), description: x.description || null,
  }));
  if (!d.experiences.length) throw bad('Minimal 1 pengalaman kerja');

  d.photo = files && files.photo ? publicPath(files.photo[0]) : existingPhoto;
  if (isCreate && !d.photo) throw bad('Foto personel wajib diunggah');
  return d;
}

async function saveChildren(db, pid, d) {
  await db.query('DELETE FROM personnel_certificates WHERE personnel_id=$1', [pid]);
  await db.query('DELETE FROM personnel_experiences WHERE personnel_id=$1', [pid]);
  for (const c of d.certificates) {
    await db.query('INSERT INTO personnel_certificates (personnel_id, name, issuer, year, file_path) VALUES ($1,$2,$3,$4,$5)',
      [pid, c.name, c.issuer, c.year, c.file_path]);
  }
  for (const x of d.experiences) {
    await db.query(`INSERT INTO personnel_experiences (personnel_id, title, organization, year_start, year_end, description)
                    VALUES ($1,$2,$3,$4,$5,$6)`, [pid, x.title, x.organization, x.year_start, x.year_end, x.description]);
  }
}

const P_COLS = ['category', 'full_name', 'nik', 'gender', 'birth_place', 'birth_date', 'phone', 'address', 'photo',
  'education_level', 'education_institution', 'education_major', 'graduation_year', 'height_cm', 'weight_kg',
  'blood_type', 'health_status', 'medical_notes', 'last_health_check', 'skills', 'languages', 'experience_years',
  'scores', 'bio', 'daily_rate', 'status'];
const pVals = (d) => P_COLS.map((c) => (c === 'languages' || c === 'scores' ? JSON.stringify(d[c]) : d[c]));

function cleanup(req) {
  Object.values(req.files || {}).flat().forEach((f) => removeFile(publicPath(f)));
}

router.post('/personnel', personnelFiles, ah(async (req, res) => {
  try {
    const d = readPersonnel(req.body, req.files, true, null);
    const email = (req.body.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('Email login personel tidak valid');
    if (!req.body.password || req.body.password.length < 6) throw bad('Password login minimal 6 karakter');
    const ex = await query('SELECT 1 FROM users WHERE LOWER(email)=$1', [email]);
    if (ex.rows.length) throw bad('Email sudah dipakai');
    const hash = await bcrypt.hash(req.body.password, 10);
    const id = await tx(async (db) => {
      const u = await db.query(`INSERT INTO users (name, email, password_hash, role, phone) VALUES ($1,$2,$3,'personnel',$4) RETURNING id`,
        [d.full_name, email, hash, d.phone]);
      const ph = P_COLS.map((_, i) => `$${i + 2}`).join(',');
      const p = await db.query(`INSERT INTO personnel (user_id, ${P_COLS.join(',')}) VALUES ($1,${ph}) RETURNING id`,
        [u.rows[0].id, ...pVals(d)]);
      await saveChildren(db, p.rows[0].id, d);
      return p.rows[0].id;
    });
    res.status(201).json({ id });
  } catch (e) { cleanup(req); throw e; }
}));

router.put('/personnel/:id', personnelFiles, ah(async (req, res) => {
  try {
    const cur = await query('SELECT * FROM personnel WHERE id=$1', [toInt(req.params.id)]);
    if (!cur.rows.length) throw notFound();
    const old = cur.rows[0];
    const d = readPersonnel(req.body, req.files, false, old.photo);
    await tx(async (db) => {
      const sets = P_COLS.map((c, i) => `${c}=$${i + 1}`).join(',');
      await db.query(`UPDATE personnel SET ${sets}, updated_at=NOW() WHERE id=$${P_COLS.length + 1}`, [...pVals(d), old.id]);
      await saveChildren(db, old.id, d);
      const email = (req.body.email || '').trim().toLowerCase();
      if (email) {
        const ex = await db.query('SELECT 1 FROM users WHERE LOWER(email)=$1 AND id<>$2', [email, old.user_id]);
        if (ex.rows.length) throw bad('Email sudah dipakai');
        await db.query('UPDATE users SET email=$1, name=$2, phone=$3 WHERE id=$4', [email, d.full_name, d.phone, old.user_id]);
      }
      if (req.body.password) {
        if (req.body.password.length < 6) throw bad('Password minimal 6 karakter');
        await db.query('UPDATE users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(req.body.password, 10), old.user_id]);
      }
      await db.query('UPDATE users SET is_active=$1 WHERE id=$2', [d.status === 'aktif', old.user_id]);
    });
    if (d.photo !== old.photo) removeFile(old.photo);
    res.json({ ok: true });
  } catch (e) { cleanup(req); throw e; }
}));

router.delete('/personnel/:id', ah(async (req, res) => {
  const { rows } = await query('SELECT user_id, photo FROM personnel WHERE id=$1', [toInt(req.params.id)]);
  if (!rows.length) throw notFound();
  await query('DELETE FROM users WHERE id=$1', [rows[0].user_id]); // cascade ke personel
  removeFile(rows[0].photo);
  res.json({ ok: true });
}));

// ---------------- Client ----------------
router.get('/users', ah(async (req, res) => {
  const role = ['client', 'admin', 'personnel'].includes(req.query.role) ? req.query.role : 'client';
  const { rows } = await query(
    `SELECT u.id, u.name, u.email, u.phone, u.organization, u.credit_balance, u.is_active, u.created_at,
            (SELECT COUNT(*)::int FROM events e WHERE e.client_id=u.id) AS event_count
       FROM users u WHERE role=$1 ORDER BY u.created_at DESC`, [role]);
  res.json(rows);
}));

router.put('/users/:id/active', ah(async (req, res) => {
  if (toInt(req.params.id) === req.user.id) throw bad('Tidak dapat menonaktifkan akun sendiri');
  await query('UPDATE users SET is_active=$1 WHERE id=$2', [!!req.body.is_active, toInt(req.params.id)]);
  res.json({ ok: true });
}));

router.post('/users/:id/credit', ah(async (req, res) => {
  const amount = toInt(req.body.amount);
  if (!amount) throw bad('Jumlah token wajib (boleh negatif untuk pengurangan)');
  const uid = toInt(req.params.id);
  const balance = await tx((db) => changeCredit(db, uid, amount, 'adjust', null,
    `Penyesuaian admin: ${(req.body.note || '-').slice(0, 200)}`));
  await notify(uid, 'Saldo token disesuaikan', `${amount > 0 ? '+' : ''}${amount} token oleh admin. Saldo: ${balance}`, '/client/kredit.html');
  res.json({ balance });
}));

// ---------------- Top up ----------------
router.get('/topups', ah(async (req, res) => {
  const params = [];
  let where = '';
  if (req.query.status) { params.push(req.query.status); where = 'WHERE t.status=$1'; }
  const { rows } = await query(
    `SELECT t.*, u.name AS user_name, u.email, u.organization, p.name AS package_name
       FROM topups t JOIN users u ON u.id=t.user_id LEFT JOIN topup_packages p ON p.id=t.package_id
       ${where} ORDER BY (t.status='pending') DESC, t.id DESC LIMIT 200`, params);
  res.json(rows);
}));

router.post('/topups/:id/:action', ah(async (req, res) => {
  if (!['approve', 'reject'].includes(req.params.action)) throw notFound();
  const approve = req.params.action === 'approve';
  const t = await tx(async (db) => {
    const { rows } = await db.query('SELECT * FROM topups WHERE id=$1 FOR UPDATE', [toInt(req.params.id)]);
    const t = rows[0];
    if (!t) throw notFound();
    if (t.status !== 'pending') throw bad('Top up sudah diproses');
    await db.query(`UPDATE topups SET status=$1, admin_note=$2, processed_by=$3, processed_at=NOW() WHERE id=$4`,
      [approve ? 'paid' : 'rejected', (req.body.note || '').slice(0, 255) || null, req.user.id, t.id]);
    if (approve) await changeCredit(db, t.user_id, t.tokens, 'topup', t.id, `Top up #${t.id} (${t.tokens} token)`);
    await notify(t.user_id, approve ? 'Top up berhasil' : 'Top up ditolak',
      approve ? `${t.tokens} token telah ditambahkan ke saldo Anda.` : `Top up #${t.id} ditolak. ${req.body.note || ''}`,
      '/client/kredit.html', db);
    return t;
  });
  res.json({ ok: true, id: t.id });
}));

// ---------------- Master data ----------------
router.get('/settings', ah(async (_req, res) => {
  const [s, sizes, types, pkgs] = await Promise.all([
    query('SELECT * FROM settings'),
    query('SELECT * FROM event_sizes ORDER BY sort_order'),
    query(`SELECT t.*, (SELECT COUNT(*)::int FROM events e WHERE e.type_id=t.id) AS used FROM event_types t ORDER BY name`),
    query('SELECT * FROM topup_packages ORDER BY sort_order, tokens'),
  ]);
  res.json({ settings: Object.fromEntries(s.rows.map((r) => [r.key, r.value])), event_sizes: sizes.rows,
    event_types: types.rows, packages: pkgs.rows });
}));

router.put('/settings', ah(async (req, res) => {
  const allowed = ['signup_bonus', 'token_price', 'payment_info'];
  for (const k of allowed) {
    if (req.body[k] !== undefined) {
      await query(`INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`,
        [k, JSON.stringify(req.body[k])]);
    }
  }
  res.json({ ok: true });
}));

router.put('/event-sizes/:code', ah(async (req, res) => {
  const cost = toInt(req.body.token_cost);
  if (cost === null || cost < 0) throw bad('Biaya token tidak valid');
  await query('UPDATE event_sizes SET token_cost=$1, label=COALESCE($2,label), description=COALESCE($3,description) WHERE code=$4',
    [cost, req.body.label || null, req.body.description || null, req.params.code]);
  res.json({ ok: true });
}));

router.post('/event-types', ah(async (req, res) => {
  const name = (req.body.name || '').trim();
  if (!name) throw bad('Nama wajib diisi');
  const { rows } = await query('INSERT INTO event_types (name, icon, created_by) VALUES ($1,$2,$3) RETURNING *',
    [name, req.body.icon || '📌', req.user.id]).catch(() => { throw bad('Nama jenis event sudah ada'); });
  res.status(201).json(rows[0]);
}));

router.put('/event-types/:id', ah(async (req, res) => {
  await query('UPDATE event_types SET name=$1, icon=$2 WHERE id=$3', [req.body.name, req.body.icon || '📌', toInt(req.params.id)]);
  res.json({ ok: true });
}));

router.delete('/event-types/:id', ah(async (req, res) => {
  await query('DELETE FROM event_types WHERE id=$1', [toInt(req.params.id)]);
  res.json({ ok: true });
}));

router.post('/packages', ah(async (req, res) => {
  const { name, tokens, bonus, price } = req.body;
  if (!name || !(toInt(tokens) > 0) || toInt(price) === null) throw bad('Lengkapi nama, token, dan harga');
  const { rows } = await query(
    `INSERT INTO topup_packages (name, tokens, bonus, price, sort_order) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [name, toInt(tokens), toInt(bonus, 0), toInt(price), toInt(req.body.sort_order, 0)]);
  res.status(201).json(rows[0]);
}));

router.put('/packages/:id', ah(async (req, res) => {
  const { name, tokens, bonus, price, is_active } = req.body;
  await query(`UPDATE topup_packages SET name=$1, tokens=$2, bonus=$3, price=$4, is_active=$5 WHERE id=$6`,
    [name, toInt(tokens), toInt(bonus, 0), toInt(price), is_active !== false, toInt(req.params.id)]);
  res.json({ ok: true });
}));

router.delete('/packages/:id', ah(async (req, res) => {
  await query('DELETE FROM topup_packages WHERE id=$1', [toInt(req.params.id)]);
  res.json({ ok: true });
}));

// ---------------- Voucher event gratis ----------------
const VOUCHER_SELECT = `
  SELECT v.*, s.label AS size_label,
         CASE WHEN NOT v.is_active THEN 'nonaktif'
              WHEN v.used_count >= v.max_uses THEN 'habis'
              WHEN v.expires_at IS NOT NULL AND v.expires_at < NOW() THEN 'kedaluwarsa'
              WHEN v.valid_from IS NOT NULL AND v.valid_from > NOW() THEN 'belum berlaku'
              ELSE 'aktif' END AS state
    FROM vouchers v LEFT JOIN event_sizes s ON s.code=v.size_code`;

router.get('/vouchers', ah(async (req, res) => {
  const params = [];
  const where = [];
  if (req.query.batch) { params.push(req.query.batch); where.push(`v.batch=$${params.length}`); }
  if (req.query.q) { params.push('%' + normalizeCode(req.query.q) + '%'); where.push(`(v.code LIKE $${params.length} OR UPPER(v.note) LIKE $${params.length})`); }
  const { rows } = await query(`${VOUCHER_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY v.created_at DESC, v.id DESC LIMIT 500`, params);
  const state = req.query.state;
  res.json(state ? rows.filter((r) => r.state === state) : rows);
}));

// Generate satu atau banyak kode sekaligus
router.post('/vouchers', ah(async (req, res) => {
  const qty = toInt(req.body.quantity, 1);
  if (qty < 1 || qty > 200) throw bad('Jumlah kode harus 1–200');
  const maxUses = toInt(req.body.max_uses, 1);
  if (maxUses < 1 || maxUses > 10000) throw bad('Kuota pemakaian harus 1–10.000');
  const sizeCode = req.body.size_code || null;
  if (sizeCode) {
    const s = await query('SELECT 1 FROM event_sizes WHERE code=$1', [sizeCode]);
    if (!s.rows.length) throw bad('Ukuran event tidak valid');
  }
  const validFrom = req.body.valid_from ? new Date(req.body.valid_from) : null;
  const expiresAt = req.body.expires_at ? new Date(req.body.expires_at) : null;
  if ((validFrom && isNaN(validFrom)) || (expiresAt && isNaN(expiresAt))) throw bad('Tanggal tidak valid');
  if (expiresAt && expiresAt < new Date()) throw bad('Tanggal kedaluwarsa sudah lewat');
  if (validFrom && expiresAt && expiresAt <= validFrom) throw bad('Kedaluwarsa harus setelah tanggal mulai berlaku');
  const note = (req.body.note || '').trim().slice(0, 200) || null;

  // kode kustom hanya untuk satu voucher; selain itu diacak
  let custom = null;
  if (req.body.code) {
    custom = normalizeCode(req.body.code);
    if (qty !== 1) throw bad('Kode kustom hanya untuk satu voucher');
    if (!/^[A-Z0-9][A-Z0-9_-]{3,38}[A-Z0-9]$/.test(custom)) throw bad('Kode kustom 5–40 karakter: huruf, angka, tanda - atau _');
  }
  const prefix = (req.body.prefix || 'SIAGA').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'SIAGA';
  const batch = `B${Date.now().toString(36).toUpperCase()}`;

  const created = await tx(async (db) => {
    const out = [];
    for (let i = 0; i < qty; i++) {
      for (let attempt = 0; attempt < 10; attempt++) {
        const code = custom || generateCode(prefix);
        const r = await db.query(
          `INSERT INTO vouchers (code, note, size_code, max_uses, valid_from, expires_at, batch, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (code) DO NOTHING RETURNING *`,
          [code, note, sizeCode, maxUses, validFrom, expiresAt, batch, req.user.id]);
        if (r.rows.length) { out.push(r.rows[0]); break; }
        if (custom) throw bad(`Kode "${custom}" sudah dipakai`);
        if (attempt === 9) throw new Error('Gagal membuat kode unik, coba lagi');
      }
    }
    return out;
  });
  res.status(201).json({ batch, count: created.length, codes: created.map((v) => v.code) });
}));

router.put('/vouchers/:id', ah(async (req, res) => {
  const id = toInt(req.params.id);
  const cur = (await query('SELECT * FROM vouchers WHERE id=$1', [id])).rows[0];
  if (!cur) throw notFound('Voucher tidak ditemukan');
  const maxUses = req.body.max_uses !== undefined ? toInt(req.body.max_uses, cur.max_uses) : cur.max_uses;
  if (maxUses < Math.max(1, cur.used_count)) throw bad(`Kuota tidak boleh di bawah jumlah yang sudah terpakai (${cur.used_count})`);
  const expiresAt = req.body.expires_at !== undefined ? (req.body.expires_at ? new Date(req.body.expires_at) : null) : cur.expires_at;
  if (expiresAt && isNaN(expiresAt)) throw bad('Tanggal tidak valid');
  const isActive = req.body.is_active !== undefined ? req.body.is_active === true || req.body.is_active === 'true' : cur.is_active;
  const note = req.body.note !== undefined ? ((req.body.note || '').trim().slice(0, 200) || null) : cur.note;
  await query('UPDATE vouchers SET max_uses=$1, expires_at=$2, is_active=$3, note=$4 WHERE id=$5', [maxUses, expiresAt, isActive, note, id]);
  res.json({ ok: true });
}));

// Hapus hanya bila belum pernah dipakai (riwayat pemakaian harus tetap utuh)
router.delete('/vouchers/:id', ah(async (req, res) => {
  const id = toInt(req.params.id);
  const cur = (await query('SELECT used_count FROM vouchers WHERE id=$1', [id])).rows[0];
  if (!cur) throw notFound('Voucher tidak ditemukan');
  if (cur.used_count > 0) throw bad('Voucher yang sudah dipakai tidak dapat dihapus — nonaktifkan saja');
  await query('DELETE FROM vouchers WHERE id=$1', [id]);
  res.json({ ok: true });
}));

router.get('/vouchers/:id/redemptions', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT r.id, r.redeemed_at, r.tokens_saved, u.name AS client_name, u.organization, u.email,
            e.id AS event_id, e.name AS event_name
       FROM voucher_redemptions r JOIN users u ON u.id=r.user_id LEFT JOIN events e ON e.id=r.event_id
      WHERE r.voucher_id=$1 ORDER BY r.redeemed_at DESC`, [toInt(req.params.id)]);
  res.json(rows);
}));

module.exports = router;
