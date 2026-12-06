/** Bungkus handler async agar error diteruskan ke middleware error */
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (msg) => new HttpError(400, msg);
const notFound = (msg = 'Data tidak ditemukan') => new HttpError(404, msg);
const forbidden = (msg = 'Akses ditolak') => new HttpError(403, msg);

const toInt = (v, def = null) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : def;
};
const toNum = (v, def = null) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : def;
};

/** Parse JSON dari field form (multipart mengirim string) */
const parseJSON = (v, def) => {
  if (v === undefined || v === null || v === '') return def;
  if (typeof v !== 'string') return v;
  try { return JSON.parse(v); } catch { return def; }
};

const isHexColor = (c) => typeof c === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(c);

/** Validasi GeoJSON geometry sederhana */
function validGeometry(g, expected) {
  if (!g || typeof g !== 'object' || g.type !== expected || !Array.isArray(g.coordinates)) return false;
  const okPt = (p) => Array.isArray(p) && p.length >= 2 && p.every(Number.isFinite)
    && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
  if (expected === 'Point') return okPt(g.coordinates);
  if (expected === 'LineString') return g.coordinates.length >= 2 && g.coordinates.length <= 20000 && g.coordinates.every(okPt);
  if (expected === 'Polygon') return g.coordinates.length >= 1
    && g.coordinates.every((ring) => Array.isArray(ring) && ring.length >= 4 && ring.every(okPt));
  return false;
}

/** Jarak haversine (meter) */
function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (lat2 - lat1) * r, dLng = (lng2 - lng1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function lineLength(coords) {
  let d = 0;
  for (let i = 1; i < coords.length; i++) d += haversine(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]);
  return d;
}

module.exports = { ah, HttpError, bad, notFound, forbidden, toInt, toNum, parseJSON, isHexColor, validGeometry, haversine, lineLength };
