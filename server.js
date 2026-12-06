require('dotenv').config();
const fs = require('fs');
const path = require('path');
const http = require('http');
const express = require('express');
const cookieParser = require('cookie-parser');
const multer = require('multer');
const realtime = require('./src/realtime');

const BASE_PATH = (process.env.BASE_PATH || '').replace(/\/+$/, '');
const app = express();
const server = http.createServer(app);
realtime.init(server, BASE_PATH);

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use((req, _res, next) => { req.body = req.body || {}; next(); });

const router = express.Router();
const publicDir = path.join(__dirname, 'public');

// Inject BASE_PATH dan sesuaikan asset root-relative pada halaman HTML
router.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const ext = path.extname(req.path);
  if (ext && ext !== '.html') return next();
  const rel = req.path.endsWith('/') ? path.join(req.path, 'index.html') : (!ext ? req.path + '.html' : req.path);
  const filePath = path.resolve(publicDir, '.' + rel);
  if (!filePath.startsWith(publicDir + path.sep) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return next();
  let html = fs.readFileSync(filePath, 'utf8');
  html = html.replace(/<head>/i, `<head>\n  <script>window.__BASE__=${JSON.stringify(BASE_PATH)};</script>`);
  if (BASE_PATH) {
    html = html.replace(/\b(href|src|action)=(["'])\/(?!\/)/gi, `$1=$2${BASE_PATH}/`);
  }
  res.type('html').send(html);
});

// ---------- File statis ----------
const nm = (p) => path.join(__dirname, 'node_modules', p);
router.use('/vendor/leaflet', express.static(nm('leaflet/dist')));
router.use('/vendor/geoman', express.static(nm('@geoman-io/leaflet-geoman-free/dist')));
router.use('/vendor/antpath', express.static(nm('leaflet-ant-path/dist')));
router.use('/vendor/chartjs', express.static(nm('chart.js/dist')));
router.use('/vendor/hls', express.static(nm('hls.js/dist')));
router.use('/uploads', express.static(path.join(__dirname, 'uploads'), { maxAge: '1d' }));
router.use(express.static(publicDir, { extensions: ['html'] }));

// ---------- API ----------
router.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date() }));
router.use('/api/auth', require('./src/routes/auth'));
router.use('/api/meta', require('./src/routes/meta').router);
router.use('/api/geo', require('./src/routes/geo').router);
router.use('/api/events', require('./src/routes/events').router);
router.use('/api', require('./src/routes/operations'));
router.use('/api/credits', require('./src/routes/credits'));
router.use('/api/portal', require('./src/routes/portal'));
router.use('/api/admin', require('./src/routes/admin'));
router.use('/api/notifications', require('./src/routes/notifications'));
router.use('/api/chat', require('./src/routes/chat'));

// Halaman sertifikat publik (verifikasi & cetak)
router.get('/sertifikat/:no', require('./src/certificate'));

router.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan' }));

app.use(BASE_PATH || '/', router);

// ---------- Error handler ----------
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  if (err instanceof multer.MulterError) {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Ukuran file terlalu besar' : `Upload gagal: ${err.message}`;
    return res.status(400).json({ error: msg });
  }
  const status = err.status || (err.message && err.message.startsWith('Tipe file') ? 400 : 500);
  if (status >= 500) console.error(err);
  const body = { error: status >= 500 ? 'Terjadi kesalahan pada server' : err.message };
  if (err.needed !== undefined) Object.assign(body, { needed: err.needed, balance: err.balance, code: 'INSUFFICIENT_CREDIT' });
  res.status(status).json(body);
});

process.env.TZ = process.env.TZ || 'Asia/Jakarta';
const PORT = Number(process.env.PORT || 3000);
server.listen(PORT, () => console.log(`SiagaEvent berjalan di http://localhost:${PORT}${BASE_PATH}`));
