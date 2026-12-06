require('dotenv').config();
const path = require('path');
const http = require('http');
const express = require('express');
const cookieParser = require('cookie-parser');
const multer = require('multer');
const realtime = require('./src/realtime');

const app = express();
const server = http.createServer(app);
realtime.init(server);

app.disable('x-powered-by');
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use((req, _res, next) => { req.body = req.body || {}; next(); });

// ---------- File statis ----------
const nm = (p) => path.join(__dirname, 'node_modules', p);
app.use('/vendor/leaflet', express.static(nm('leaflet/dist')));
app.use('/vendor/geoman', express.static(nm('@geoman-io/leaflet-geoman-free/dist')));
app.use('/vendor/antpath', express.static(nm('leaflet-ant-path/dist')));
app.use('/vendor/chartjs', express.static(nm('chart.js/dist')));
app.use('/vendor/hls', express.static(nm('hls.js/dist')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads'), { maxAge: '1d' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

// ---------- API ----------
app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date() }));
app.use('/api/auth', require('./src/routes/auth'));
app.use('/api/meta', require('./src/routes/meta').router);
app.use('/api/geo', require('./src/routes/geo').router);
app.use('/api/events', require('./src/routes/events').router);
app.use('/api', require('./src/routes/operations'));
app.use('/api/credits', require('./src/routes/credits'));
app.use('/api/portal', require('./src/routes/portal'));
app.use('/api/admin', require('./src/routes/admin'));
app.use('/api/notifications', require('./src/routes/notifications'));
app.use('/api/chat', require('./src/routes/chat'));

// Halaman sertifikat publik (verifikasi & cetak)
app.get('/sertifikat/:no', require('./src/certificate'));

app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan' }));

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
server.listen(PORT, () => console.log(`SiagaEvent berjalan di http://localhost:${PORT}`));
