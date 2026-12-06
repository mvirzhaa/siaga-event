// Membungkus Leaflet (JS + CSS) menjadi string agar peta di WebView tidak bergantung pada CDN.
// Jalankan ulang bila versi leaflet diperbarui: node scripts/build-leaflet-assets.js
const fs = require('fs');
const path = require('path');
const dist = path.join(__dirname, '..', 'node_modules', 'leaflet', 'dist');
const js = fs.readFileSync(path.join(dist, 'leaflet.js'), 'utf8');
const css = fs.readFileSync(path.join(dist, 'leaflet.css'), 'utf8');
const out = `/* eslint-disable */\n// Dibuat otomatis oleh scripts/build-leaflet-assets.js — Leaflet ${require('leaflet/package.json').version} (BSD-2-Clause)\n` +
  `export const LEAFLET_JS = ${JSON.stringify(js)};\nexport const LEAFLET_CSS = ${JSON.stringify(css)};\n`;
fs.writeFileSync(path.join(__dirname, '..', 'src', 'vendor', 'leaflet-assets.js'), out);
console.log('✓ src/vendor/leaflet-assets.js', Math.round(out.length / 1024), 'KB');
