const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..', 'uploads');

const IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg'];
const DOC_EXT = [...IMAGE_EXT, '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.zip', '.rar'];

function storage(sub) {
  const dir = path.join(ROOT, sub);
  fs.mkdirSync(dir, { recursive: true });
  return multer.diskStorage({
    destination: dir,
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${Date.now()}-${crypto.randomBytes(5).toString('hex')}${ext}`);
    },
  });
}

/** Upload event: cover (1 gambar) + documents (banyak file) */
const eventUpload = multer({
  storage: storage('events'),
  limits: { fileSize: 15 * 1024 * 1024, files: 21 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const allowed = file.fieldname === 'cover' ? IMAGE_EXT.filter((e) => e !== '.svg') : DOC_EXT;
    if (!allowed.includes(ext)) return cb(new Error(`Tipe file ${ext} tidak diizinkan`));
    cb(null, true);
  },
});

const personnelUpload = multer({
  storage: storage('personnel'),
  limits: { fileSize: 8 * 1024 * 1024, files: 30 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const allowed = file.fieldname === 'photo' ? IMAGE_EXT.filter((e) => e !== '.svg') : [...IMAGE_EXT, '.pdf'];
    if (!allowed.includes(ext)) return cb(new Error(`Tipe file ${ext} tidak diizinkan`));
    cb(null, true);
  },
});

const proofUpload = multer({
  storage: storage('topup'),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!['.jpg', '.jpeg', '.png', '.webp', '.pdf'].includes(ext)) return cb(new Error('Bukti harus gambar/PDF'));
    cb(null, true);
  },
});

/** Foto laporan kejadian, presensi, & foto subjek tugas khusus */
const photoUpload = (sub) => multer({
  storage: storage(sub),
  limits: { fileSize: 10 * 1024 * 1024, files: 6 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!['.jpg', '.jpeg', '.png', '.webp', '.heic'].includes(ext)) return cb(new Error('Tipe file ' + ext + ' tidak diizinkan, harus foto'));
    cb(null, true);
  },
});

/** Path publik untuk disimpan ke DB, mis. /uploads/events/xxx.jpg */
const publicPath = (file) => '/uploads/' + path.relative(ROOT, file.path).split(path.sep).join('/');

function removeFile(publicUrl) {
  if (!publicUrl || !publicUrl.startsWith('/uploads/')) return;
  const p = path.join(ROOT, publicUrl.replace('/uploads/', ''));
  fs.unlink(p, () => {});
}

module.exports = { eventUpload, personnelUpload, proofUpload, photoUpload, publicPath, removeFile, ROOT };
