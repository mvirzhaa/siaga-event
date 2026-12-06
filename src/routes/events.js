// Event milik client + fitur peta operasi
const router = require('express').Router();
const { query, tx } = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { changeCredit } = require('../credits');
const { normalizeCode, assertUsable, lockVoucher } = require('../vouchers');
const { eventUpload, publicPath, removeFile } = require('../upload');
const { emitToEvent, notify } = require('../realtime');
const { ah, bad, notFound, forbidden, toInt, toNum, parseJSON, isHexColor, validGeometry } = require('../util');
const { PIN_CATEGORIES } = require('./meta');
const QRCode = require('qrcode');

router.use(requireAuth);

const EVENT_SELECT = `
  SELECT e.*, t.name AS type_name, t.icon AS type_icon, s.label AS size_label,
         u.name AS client_name, u.organization AS client_org,
         (SELECT v.code FROM vouchers v WHERE v.id=e.voucher_id) AS voucher_code,
         (SELECT COUNT(*)::int FROM map_features f WHERE f.event_id=e.id) AS feature_count,
         (SELECT COUNT(*)::int FROM hires h WHERE h.event_id=e.id AND h.status='accepted') AS personnel_count,
         (SELECT COUNT(*)::int FROM hires h WHERE h.event_id=e.id AND h.status='pending') AS pending_count,
         (SELECT COUNT(*)::int FROM panic_alerts a WHERE a.event_id=e.id AND a.status='aktif') AS active_panics,
         (SELECT COUNT(*)::int FROM incident_reports r WHERE r.event_id=e.id AND r.status='baru') AS new_reports
    FROM events e
    LEFT JOIN event_types t ON t.id=e.type_id
    LEFT JOIN event_sizes s ON s.code=e.size_code
    JOIN users u ON u.id=e.client_id`;

/** Ambil event & pastikan user adalah pemilik (atau admin) */
async function ownedEvent(req, id) {
  const { rows } = await query(`${EVENT_SELECT} WHERE e.id=$1`, [toInt(id)]);
  const ev = rows[0];
  if (!ev) throw notFound('Event tidak ditemukan');
  if (req.user.role !== 'admin' && ev.client_id !== req.user.id) throw forbidden('Event ini bukan milik Anda');
  return ev;
}

/** Pemilik, admin, atau personel yang di-hire (pending/accepted) boleh melihat */
async function viewableEvent(req, id) {
  const { rows } = await query(`${EVENT_SELECT} WHERE e.id=$1`, [toInt(id)]);
  const ev = rows[0];
  if (!ev) throw notFound('Event tidak ditemukan');
  if (req.user.role === 'admin' || ev.client_id === req.user.id) return ev;
  if (req.user.personnel_id) {
    const h = await query(`SELECT 1 FROM hires WHERE event_id=$1 AND personnel_id=$2 AND status IN ('pending','accepted')`,
      [ev.id, req.user.personnel_id]);
    if (h.rows.length) return ev;
  }
  throw forbidden();
}

function readEventFields(body) {
  const f = {
    name: (body.name || '').trim(),
    description: body.description || null,
    start_at: body.start_at ? new Date(body.start_at) : null,
    end_at: body.end_at ? new Date(body.end_at) : null,
    lat: toNum(body.lat),
    lng: toNum(body.lng),
    address: body.address || null,
    type_id: toInt(body.type_id),
    size_code: body.size_code,
    open_recruitment: !(body.open_recruitment === 'false' || body.open_recruitment === false),
    recruitment_note: (body.recruitment_note || '').slice(0, 255) || null,
    attendance_radius_m: Math.min(Math.max(toInt(body.attendance_radius_m, 200), 20), 5000),
  };
  if (!f.name) throw bad('Nama event wajib diisi');
  if (!f.start_at || isNaN(f.start_at) || !f.end_at || isNaN(f.end_at)) throw bad('Waktu mulai & selesai wajib diisi');
  if (f.end_at <= f.start_at) throw bad('Waktu selesai harus setelah waktu mulai');
  if (f.lat === null || f.lng === null || Math.abs(f.lat) > 90 || Math.abs(f.lng) > 180) throw bad('Lokasi event wajib dipilih di peta');
  if (!f.type_id) throw bad('Jenis event wajib dipilih');
  if (!f.size_code) throw bad('Ukuran event wajib dipilih');
  return f;
}

function cleanupFiles(req) {
  const files = req.files || {};
  Object.values(files).flat().forEach((f) => removeFile(publicPath(f)));
}

const uploadFields = eventUpload.fields([{ name: 'cover', maxCount: 1 }, { name: 'documents', maxCount: 20 }]);

// ---------------- Event ----------------
router.get('/', ah(async (req, res) => {
  const params = [];
  let where = '';
  if (req.user.role === 'client') { params.push(req.user.id); where = 'WHERE e.client_id=$1'; }
  else if (req.user.role !== 'admin') throw forbidden();
  const { rows } = await query(`${EVENT_SELECT} ${where} ORDER BY e.start_at DESC`, params);
  res.json(rows);
}));

// Cek voucher sebelum membuat event (tidak memakai kuota)
router.post('/voucher/check', requireRole('client'), ah(async (req, res) => {
  const code = normalizeCode(req.body.code);
  if (!code) throw bad('Masukkan kode voucher');
  const { rows } = await query('SELECT * FROM vouchers WHERE code=$1', [code]);
  const sizes = await query('SELECT code, label FROM event_sizes');
  const labels = Object.fromEntries(sizes.rows.map((s) => [s.code, s.label]));
  assertUsable(rows[0], req.body.size_code, labels);
  const v = rows[0];
  res.json({ ok: true, code: v.code, note: v.note, size_code: v.size_code, size_label: v.size_code ? labels[v.size_code] : null,
    expires_at: v.expires_at, remaining: v.max_uses - v.used_count });
}));

router.post('/', requireRole('client'), uploadFields, ah(async (req, res) => {
  try {
    const f = readEventFields(req.body);
    const size = await query('SELECT * FROM event_sizes WHERE code=$1', [f.size_code]);
    if (!size.rows.length) throw bad('Ukuran event tidak valid');
    const type = await query('SELECT 1 FROM event_types WHERE id=$1', [f.type_id]);
    if (!type.rows.length) throw bad('Jenis event tidak valid');
    const cost = size.rows[0].token_cost;
    const cover = req.files && req.files.cover ? publicPath(req.files.cover[0]) : null;
    const voucherCode = normalizeCode(req.body.voucher_code);

    const event = await tx(async (db) => {
      // voucher dikunci & divalidasi di dalam transaksi yang sama dengan pembuatan event,
      // sehingga kuota tidak bisa terpakai ganda dan ikut batal bila pembuatan event gagal
      let voucher = null;
      if (voucherCode) {
        voucher = await lockVoucher(db, voucherCode);
        const labels = { [size.rows[0].code]: size.rows[0].label };
        if (voucher && voucher.size_code && voucher.size_code !== f.size_code) {
          const other = await db.query('SELECT label FROM event_sizes WHERE code=$1', [voucher.size_code]);
          if (other.rows[0]) labels[voucher.size_code] = other.rows[0].label;
        }
        assertUsable(voucher, f.size_code, labels);
      }
      const { rows } = await db.query(
        `INSERT INTO events (client_id, name, description, start_at, end_at, lat, lng, address, type_id, size_code, token_cost, cover_photo,
                             open_recruitment, recruitment_note, attendance_radius_m, voucher_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
        [req.user.id, f.name, f.description, f.start_at, f.end_at, f.lat, f.lng, f.address, f.type_id, f.size_code, cost, cover,
          f.open_recruitment, f.recruitment_note, f.attendance_radius_m, voucher ? voucher.id : null]);
      const ev = rows[0];
      if (voucher) {
        // gratis: saldo tidak berubah, hanya dicatat di riwayat (amount 0)
        await db.query('UPDATE vouchers SET used_count=used_count+1 WHERE id=$1', [voucher.id]);
        await db.query(`INSERT INTO voucher_redemptions (voucher_id, user_id, event_id, tokens_saved) VALUES ($1,$2,$3,$4)`,
          [voucher.id, req.user.id, ev.id, cost]);
        await changeCredit(db, req.user.id, 0, 'voucher', ev.id,
          `Event "${ev.name}" gratis dengan voucher ${voucher.code} (hemat ${cost} token)`);
      } else {
        // potong token — gagal jika saldo kurang (transaksi di-rollback)
        await changeCredit(db, req.user.id, -cost, 'event', ev.id, `Pembuatan event "${ev.name}" (${size.rows[0].label})`);
      }
      for (const d of (req.files && req.files.documents) || []) {
        await db.query(
          `INSERT INTO event_documents (event_id, file_path, original_name, mime_type, size_bytes) VALUES ($1,$2,$3,$4,$5)`,
          [ev.id, publicPath(d), d.originalname, d.mimetype, d.size]);
      }
      return ev;
    });
    res.status(201).json(event);
  } catch (err) {
    cleanupFiles(req);
    throw err;
  }
}));

router.get('/:id', ah(async (req, res) => {
  const ev = await viewableEvent(req, req.params.id);
  const docs = await query('SELECT * FROM event_documents WHERE event_id=$1 ORDER BY uploaded_at', [ev.id]);
  res.json({ ...ev, documents: docs.rows });
}));

router.put('/:id', requireRole('client', 'admin'), uploadFields, ah(async (req, res) => {
  try {
    const ev = await ownedEvent(req, req.params.id);
    if (ev.status !== 'aktif') throw bad('Event yang sudah selesai/dibatalkan tidak dapat diubah');
    const f = readEventFields(req.body);
    const newSize = await query('SELECT * FROM event_sizes WHERE code=$1', [f.size_code]);
    if (!newSize.rows.length) throw bad('Ukuran event tidak valid');
    const newCost = newSize.rows[0].token_cost;
    const cover = req.files && req.files.cover ? publicPath(req.files.cover[0]) : ev.cover_photo;

    const updated = await tx(async (db) => {
      let tokenCost = ev.token_cost;
      // naik ukuran -> bayar selisih; turun ukuran tidak ada pengembalian
      if (newCost > ev.token_cost) {
        await changeCredit(db, ev.client_id, -(newCost - ev.token_cost), 'upgrade', ev.id,
          `Upgrade ukuran event "${f.name}" ke ${newSize.rows[0].label}`);
        tokenCost = newCost;
      }
      const { rows } = await db.query(
        `UPDATE events SET name=$1, description=$2, start_at=$3, end_at=$4, lat=$5, lng=$6, address=$7, type_id=$8,
                size_code=$9, token_cost=$10, cover_photo=$11, open_recruitment=$13, recruitment_note=$14,
                attendance_radius_m=$15, updated_at=NOW() WHERE id=$12 RETURNING *`,
        [f.name, f.description, f.start_at, f.end_at, f.lat, f.lng, f.address, f.type_id, f.size_code, tokenCost, cover, ev.id,
          f.open_recruitment, f.recruitment_note, f.attendance_radius_m]);
      for (const d of (req.files && req.files.documents) || []) {
        await db.query(
          `INSERT INTO event_documents (event_id, file_path, original_name, mime_type, size_bytes) VALUES ($1,$2,$3,$4,$5)`,
          [ev.id, publicPath(d), d.originalname, d.mimetype, d.size]);
      }
      return rows[0];
    });
    if (cover !== ev.cover_photo) removeFile(ev.cover_photo);
    res.json(updated);
  } catch (err) {
    cleanupFiles(req);
    throw err;
  }
}));

router.delete('/:id/documents/:docId', requireRole('client', 'admin'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  const { rows } = await query('DELETE FROM event_documents WHERE id=$1 AND event_id=$2 RETURNING file_path',
    [toInt(req.params.docId), ev.id]);
  if (!rows.length) throw notFound('Dokumen tidak ditemukan');
  removeFile(rows[0].file_path);
  res.json({ ok: true });
}));

router.post('/:id/status', requireRole('client', 'admin'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  const status = req.body.status;
  if (!['selesai', 'dibatalkan', 'aktif'].includes(status)) throw bad('Status tidak valid');
  await tx(async (db) => {
    await db.query('UPDATE events SET status=$1, updated_at=NOW() WHERE id=$2', [status, ev.id]);
    if (status === 'dibatalkan') {
      const hires = await db.query(
        `UPDATE hires h SET status='cancelled' FROM personnel p
          WHERE h.personnel_id=p.id AND h.event_id=$1 AND h.status IN ('pending','accepted')
          RETURNING p.user_id`, [ev.id]);
      await db.query(`UPDATE dispatches SET status='dibatalkan', updated_at=NOW()
                       WHERE event_id=$1 AND status NOT IN ('tiba','dibatalkan')`, [ev.id]);
      for (const h of hires.rows) {
        await notify(h.user_id, 'Event dibatalkan', `Event "${ev.name}" dibatalkan oleh penyelenggara.`, '/personel/', db);
      }
    }
  });
  res.json({ ok: true });
}));

// ---------------- Fitur peta (pin, zona, rute, CCTV) ----------------
const KIND_GEOM = { pin: 'Point', cctv: 'Point', zone: 'Polygon', route: 'LineString' };
const STREAM_TYPES = ['hls', 'mjpeg', 'iframe', 'video', 'youtube'];

function readFeature(body, kind) {
  const geometry = parseJSON(body.geometry, null);
  if (!validGeometry(geometry, KIND_GEOM[kind])) throw bad(`Geometri ${kind} tidak valid`);
  const name = (body.name || '').trim();
  if (!name) throw bad('Nama wajib diisi');
  const color = isHexColor(body.color) ? body.color : '#2563eb';
  const p = parseJSON(body.props, {}) || {};
  const props = {};
  if (kind === 'pin') {
    props.capacity = toInt(p.capacity, null);
  }
  if (kind === 'zone') {
    props.linked_pin_ids = Array.isArray(p.linked_pin_ids) ? p.linked_pin_ids.map((x) => toInt(x)).filter(Boolean) : [];
    props.opacity = Math.min(Math.max(toNum(p.opacity, 0.25), 0.05), 0.9);
  }
  if (kind === 'route') {
    props.from_id = toInt(p.from_id);
    props.to_id = toInt(p.to_id);
    props.mode = ['jalan', 'kendaraan', 'lurus', 'manual'].includes(p.mode) ? p.mode : 'manual';
    props.animated = p.animated !== false;
    props.speed = Math.min(Math.max(toInt(p.speed, 600), 100), 3000); // ms per siklus animasi (makin kecil makin cepat)
    props.weight = Math.min(Math.max(toInt(p.weight, 6), 2), 14);
    props.distance_m = toInt(p.distance_m);
  }
  if (kind === 'cctv') {
    const url = (p.stream_url || '').trim();
    if (!/^https?:\/\//i.test(url) && !/^rtsp:\/\//i.test(url)) throw bad('URL stream CCTV harus diawali http(s):// (rtsp perlu di-relay ke HLS)');
    props.stream_url = url;
    props.stream_type = STREAM_TYPES.includes(p.stream_type) ? p.stream_type : 'hls';
    props.direction = toInt(p.direction, null);
  }
  let category = body.category || null;
  if (kind === 'pin' && !PIN_CATEGORIES.some((c) => c.code === category)) category = 'lainnya';
  return { name, color, category, description: body.description || null, geometry, props };
}

router.get('/:id/features', ah(async (req, res) => {
  const ev = await viewableEvent(req, req.params.id);
  const { rows } = await query('SELECT * FROM map_features WHERE event_id=$1 ORDER BY kind, id', [ev.id]);
  const owner = req.user.role === 'admin' || ev.client_id === req.user.id;
  // token QR hanya untuk pemilik event (agar personel tidak bisa memalsukan scan)
  if (!owner) rows.forEach((r) => delete r.qr_token);
  res.json(rows);
}));

// ---------------- QR checkpoint per pin ----------------
const qrText = (eventId, token) => `SIAGAEVENT|CP|${eventId}|${token}`;

router.get('/:id/features/:fid/qr', requireRole('client', 'admin'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  const { rows } = await query(`SELECT qr_token FROM map_features WHERE id=$1 AND event_id=$2 AND kind='pin'`,
    [toInt(req.params.fid), ev.id]);
  if (!rows.length) throw notFound('Pin tidak ditemukan');
  const text = qrText(ev.id, rows[0].qr_token);
  res.type('image/svg+xml').send(await QRCode.toString(text, { type: 'svg', errorCorrectionLevel: 'M', margin: 1, width: 512 }));
}));

// Halaman cetak semua QR titik (A4, 2 kolom)
router.get('/:id/qr-print', requireRole('client', 'admin'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  const { rows } = await query(`SELECT id, name, category, qr_token, geometry FROM map_features WHERE event_id=$1 AND kind='pin' ORDER BY name`, [ev.id]);
  const only = toInt(req.query.fid);
  const list = only ? rows.filter((r) => r.id === only) : rows;
  const cats = Object.fromEntries(PIN_CATEGORIES.map((c) => [c.code, c]));
  const e = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cards = await Promise.all(list.map(async (f) => {
    const svg = await QRCode.toString(qrText(ev.id, f.qr_token), { type: 'svg', errorCorrectionLevel: 'M', margin: 1 });
    const c = cats[f.category] || cats.lainnya;
    return `<div class="card"><div class="cat" style="background:${c.color}">${c.icon} ${e(c.name)}</div>
      <div class="qr">${svg}</div><h2>${e(f.name)}</h2>
      <div class="ev">${e(ev.name)}</div><div class="id">Titik #${f.id} · Scan dengan aplikasi SiagaEvent</div></div>`;
  }));
  res.send(`<!doctype html><html lang="id"><head><meta charset="utf-8"><title>QR Titik — ${e(ev.name)}</title>
  <style>@page{size:A4;margin:10mm}body{font-family:Arial,sans-serif;margin:0;background:#f1f5f9}
  .bar{padding:12px;text-align:center}.bar button{padding:10px 18px;border:0;border-radius:8px;background:#0b1324;color:#fff;font-weight:700;cursor:pointer}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:8mm;padding:8mm;max-width:190mm;margin:auto}
  .card{background:#fff;border:2px dashed #94a3b8;border-radius:10px;padding:6mm;text-align:center;break-inside:avoid}
  .cat{display:inline-block;color:#fff;padding:3px 12px;border-radius:999px;font-weight:700;font-size:11pt}
  .qr svg{width:62mm;height:62mm;margin:4mm auto;display:block}h2{margin:2mm 0;font-size:15pt}
  .ev{color:#475569;font-size:10pt}.id{color:#94a3b8;font-size:8pt;margin-top:2mm}
  @media print{.bar{display:none}body{background:#fff}}</style></head><body>
  <div class="bar"><button onclick="print()">🖨️ Cetak QR (${list.length} titik)</button></div>
  <div class="grid">${cards.join('') || '<p>Belum ada pin.</p>'}</div></body></html>`);
}));

router.get('/:id/scans', requireRole('client', 'admin'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  const params = [ev.id];
  let extra = '';
  if (toInt(req.query.feature_id)) { params.push(toInt(req.query.feature_id)); extra = ' AND s.feature_id=$2'; }
  const { rows } = await query(
    `SELECT s.*, f.name AS feature_name, f.category, p.photo FROM checkpoint_scans s
       JOIN map_features f ON f.id=s.feature_id JOIN personnel p ON p.id=s.personnel_id
      WHERE s.event_id=$1${extra} ORDER BY s.scanned_at DESC LIMIT 500`, params);
  res.json(rows);
}));

router.post('/:id/features', requireRole('client', 'admin'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  const kind = req.body.kind;
  if (!KIND_GEOM[kind]) throw bad('Jenis fitur tidak valid');
  const f = readFeature(req.body, kind);
  const { rows } = await query(
    `INSERT INTO map_features (event_id, kind, name, category, color, description, geometry, props)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [ev.id, kind, f.name, f.category, f.color, f.description, f.geometry, f.props]);
  emitToEvent(ev.id, 'feature:changed', { action: 'create', feature: rows[0] });
  res.status(201).json(rows[0]);
}));

router.put('/:id/features/:fid', requireRole('client', 'admin'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  const cur = await query('SELECT * FROM map_features WHERE id=$1 AND event_id=$2', [toInt(req.params.fid), ev.id]);
  if (!cur.rows.length) throw notFound('Fitur tidak ditemukan');
  const kind = cur.rows[0].kind;
  const merged = {
    name: req.body.name ?? cur.rows[0].name,
    color: req.body.color ?? cur.rows[0].color,
    category: req.body.category ?? cur.rows[0].category,
    description: req.body.description ?? cur.rows[0].description,
    geometry: req.body.geometry ?? cur.rows[0].geometry,
    props: { ...cur.rows[0].props, ...(parseJSON(req.body.props, {}) || {}) },
  };
  const f = readFeature(merged, kind);
  const { rows } = await query(
    `UPDATE map_features SET name=$1, category=$2, color=$3, description=$4, geometry=$5, props=$6, updated_at=NOW()
      WHERE id=$7 RETURNING *`,
    [f.name, f.category, f.color, f.description, f.geometry, f.props, cur.rows[0].id]);
  emitToEvent(ev.id, 'feature:changed', { action: 'update', feature: rows[0] });
  res.json(rows[0]);
}));

router.delete('/:id/features/:fid', requireRole('client', 'admin'), ah(async (req, res) => {
  const ev = await ownedEvent(req, req.params.id);
  const { rows } = await query('DELETE FROM map_features WHERE id=$1 AND event_id=$2 RETURNING id',
    [toInt(req.params.fid), ev.id]);
  if (!rows.length) throw notFound('Fitur tidak ditemukan');
  emitToEvent(ev.id, 'feature:changed', { action: 'delete', id: rows[0].id });
  res.json({ ok: true });
}));

module.exports = { router, ownedEvent, viewableEvent };
