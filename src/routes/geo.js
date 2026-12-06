// Proxy geocoding (Nominatim) & routing (OSRM) — dengan cache agar hemat & sesuai kebijakan OSM
const router = require('express').Router();
const { requireAuth } = require('../auth');
const { ah, bad, toNum, lineLength } = require('../util');

const cache = new Map();
const CACHE_MAX = 2000;
function cacheGet(k) { return cache.get(k); }
function cacheSet(k, v) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(k, v);
}

const UA = () => process.env.GEOCODER_UA || 'SiagaEvent/1.0';

async function fetchJSON(url, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA(), 'Accept-Language': 'id' }, signal: ctrl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

// Alamat dari titik koordinat (titik tengah peta)
router.get('/reverse', requireAuth, ah(async (req, res) => {
  const lat = toNum(req.query.lat), lng = toNum(req.query.lng);
  if (lat === null || lng === null) throw bad('lat/lng wajib');
  const key = `r:${lat.toFixed(5)},${lng.toFixed(5)}`;
  if (cacheGet(key)) return res.json(cacheGet(key));
  try {
    const j = await fetchJSON(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`);
    const out = { address: j.display_name || null, detail: j.address || {}, lat, lng };
    cacheSet(key, out);
    res.json(out);
  } catch (e) {
    res.json({ address: null, lat, lng, error: 'Layanan alamat tidak dapat dihubungi' });
  }
}));

// Cari tempat berdasarkan nama
router.get('/search', requireAuth, ah(async (req, res) => {
  const q = (req.query.q || '').trim();
  if (q.length < 3) return res.json([]);
  const key = `s:${q.toLowerCase()}`;
  if (cacheGet(key)) return res.json(cacheGet(key));
  try {
    const j = await fetchJSON(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=id&q=${encodeURIComponent(q)}`);
    const out = j.map((x) => ({ name: x.display_name, lat: Number(x.lat), lng: Number(x.lon) }));
    cacheSet(key, out);
    res.json(out);
  } catch {
    res.json([]);
  }
}));

/**
 * Rute antar titik.
 * mode = jalan (jalan kaki, OSRM foot) | kendaraan (OSRM car) | lurus (garis lurus)
 * Jika server routing tidak bisa dihubungi -> fallback garis lurus.
 */
async function computeRoute(from, to, mode = 'jalan') {
  const straight = () => {
    const coords = [[from.lng, from.lat], [to.lng, to.lat]];
    const d = lineLength(coords);
    return { geometry: { type: 'LineString', coordinates: coords }, distance_m: Math.round(d),
      duration_s: Math.round(d / 1.3), mode: 'lurus' };
  };
  if (mode === 'lurus') return straight();
  const profile = mode === 'kendaraan' ? 'routed-car/route/v1/driving' : 'routed-foot/route/v1/foot';
  const key = `o:${profile}:${from.lat.toFixed(5)},${from.lng.toFixed(5)}>${to.lat.toFixed(5)},${to.lng.toFixed(5)}`;
  if (cacheGet(key)) return cacheGet(key);
  try {
    const j = await fetchJSON(`https://routing.openstreetmap.de/${profile}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`);
    if (!j.routes || !j.routes.length) return { ...straight(), fallback: true };
    const r = j.routes[0];
    const coords = [[from.lng, from.lat], ...r.geometry.coordinates, [to.lng, to.lat]];
    const out = { geometry: { type: 'LineString', coordinates: coords }, distance_m: Math.round(r.distance),
      duration_s: Math.round(r.duration), mode };
    cacheSet(key, out);
    return out;
  } catch {
    return { ...straight(), fallback: true };
  }
}

router.get('/route', requireAuth, ah(async (req, res) => {
  const from = { lat: toNum(req.query.from_lat), lng: toNum(req.query.from_lng) };
  const to = { lat: toNum(req.query.to_lat), lng: toNum(req.query.to_lng) };
  if ([from.lat, from.lng, to.lat, to.lng].includes(null)) throw bad('Koordinat asal/tujuan wajib');
  res.json(await computeRoute(from, to, req.query.mode));
}));

module.exports = { router, computeRoute };
