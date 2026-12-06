const router = require('express').Router();
const { query } = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { ah, bad } = require('../util');

// Kategori pin pada peta operasi (dipakai web & mobile)
const PIN_CATEGORIES = [
  { code: 'pos_keamanan', name: 'Pos Keamanan', icon: '🛡️', color: '#1d4ed8' },
  { code: 'pos_tenant', name: 'Pos Tenant', icon: '🏪', color: '#ea580c' },
  { code: 'pos_medis', name: 'Pos Medis', icon: '⛑️', color: '#dc2626' },
  { code: 'pintu_masuk', name: 'Pintu Masuk', icon: '🚪', color: '#16a34a' },
  { code: 'pintu_keluar', name: 'Pintu Keluar / Evakuasi', icon: '🏃', color: '#15803d' },
  { code: 'panggung', name: 'Panggung / Area Utama', icon: '🎤', color: '#9333ea' },
  { code: 'parkir', name: 'Parkir', icon: '🅿️', color: '#0369a1' },
  { code: 'titik_kumpul', name: 'Titik Kumpul', icon: '📢', color: '#ca8a04' },
  { code: 'kebersihan', name: 'Pos Kebersihan', icon: '🧹', color: '#0d9488' },
  { code: 'toilet', name: 'Toilet', icon: '🚻', color: '#64748b' },
  { code: 'lainnya', name: 'Lainnya', icon: '📍', color: '#475569' },
];

const SCORE_AXES = [
  { key: 'fisik', label: 'Kebugaran Fisik' },
  { key: 'komunikasi', label: 'Komunikasi' },
  { key: 'disiplin', label: 'Kedisiplinan' },
  { key: 'kesigapan', label: 'Kesigapan' },
  { key: 'teknis', label: 'Keahlian Teknis' },
  { key: 'kepemimpinan', label: 'Kepemimpinan' },
];

const INCIDENT_CATEGORIES = [
  { code: 'keributan', name: 'Keributan / Perkelahian', icon: '🥊' },
  { code: 'pencurian', name: 'Pencurian / Copet', icon: '👜' },
  { code: 'medis', name: 'Kondisi Medis / Pingsan', icon: '🚑' },
  { code: 'kebakaran', name: 'Kebakaran / Asap', icon: '🔥' },
  { code: 'mencurigakan', name: 'Barang / Orang Mencurigakan', icon: '🕵️' },
  { code: 'kerumunan', name: 'Kerumunan Padat / Desak-desakan', icon: '👥' },
  { code: 'kehilangan', name: 'Orang / Barang Hilang', icon: '🔎' },
  { code: 'fasilitas', name: 'Kerusakan Fasilitas', icon: '🛠️' },
  { code: 'lalu_lintas', name: 'Lalu Lintas / Parkir', icon: '🚗' },
  { code: 'lainnya', name: 'Lainnya', icon: '📝' },
];

const TASK_TYPES = [
  { code: 'kawal_vip', name: 'Pengawalan VIP / Tamu', icon: '🕶️' },
  { code: 'jaga_objek', name: 'Penjagaan Objek / Barang', icon: '📦' },
  { code: 'jaga_area', name: 'Penjagaan Area Terbatas', icon: '🚧' },
  { code: 'patroli', name: 'Patroli Rute', icon: '🚶' },
  { code: 'medis', name: 'Siaga Medis Khusus', icon: '⛑️' },
  { code: 'lainnya', name: 'Lainnya', icon: '📌' },
];

router.get('/', ah(async (_req, res) => {
  const [sizes, types, cats] = await Promise.all([
    query('SELECT * FROM event_sizes ORDER BY sort_order'),
    query('SELECT id, name, icon FROM event_types ORDER BY name'),
    query('SELECT * FROM personnel_categories ORDER BY name'),
  ]);
  res.json({
    event_sizes: sizes.rows,
    event_types: types.rows,
    personnel_categories: cats.rows,
    pin_categories: PIN_CATEGORIES,
    score_axes: SCORE_AXES,
    incident_categories: INCIDENT_CATEGORIES,
    task_types: TASK_TYPES,
  });
}));

// Client/admin boleh menambah jenis event baru
router.post('/event-types', requireAuth, requireRole('client', 'admin'), ah(async (req, res) => {
  const name = (req.body.name || '').trim();
  if (name.length < 3 || name.length > 80) throw bad('Nama jenis event 3–80 karakter');
  const icon = (req.body.icon || '📌').slice(0, 10);
  const { rows } = await query(
    `INSERT INTO event_types (name, icon, created_by) VALUES ($1,$2,$3)
     ON CONFLICT (name) DO UPDATE SET name=EXCLUDED.name RETURNING id, name, icon`,
    [name, icon, req.user.id]);
  res.status(201).json(rows[0]);
}));

module.exports = { router, PIN_CATEGORIES, SCORE_AXES, INCIDENT_CATEGORIES, TASK_TYPES };
