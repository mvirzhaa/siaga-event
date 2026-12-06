// Sertifikat apresiasi otomatis (rating ≥ 4). Halaman publik untuk verifikasi & cetak / simpan PDF.
const { query } = require('./db');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const D = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' });

module.exports = async function certificatePage(req, res, next) {
  try {
    const { rows } = await query(
      `SELECT h.certificate_no, h.certificate_issued_at, h.rating, h.rating_comment, h.agreed_rate,
              p.full_name, p.photo, pc.name AS category_name, e.name AS event_name, e.start_at, e.end_at, e.address,
              u.name AS client_name, u.organization AS client_org
         FROM hires h JOIN personnel p ON p.id=h.personnel_id JOIN personnel_categories pc ON pc.code=p.category
         JOIN events e ON e.id=h.event_id JOIN users u ON u.id=e.client_id
        WHERE h.certificate_no=$1`, [req.params.no]);
    const c = rows[0];
    if (!c) {
      return res.status(404).send('<!doctype html><meta charset="utf-8"><body style="font-family:sans-serif;padding:40px"><h2>Sertifikat tidak ditemukan</h2><p>Nomor sertifikat tidak valid.</p></body>');
    }
    const stars = '★'.repeat(c.rating) + '☆'.repeat(5 - c.rating);
    const predikat = c.rating === 5 ? 'Sangat Memuaskan' : 'Memuaskan';
    res.send(`<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sertifikat ${esc(c.certificate_no)}</title>
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;800&family=Playfair+Display:wght@700&display=swap" rel="stylesheet">
<style>
  @page { size: A4 landscape; margin: 0; }
  body { margin: 0; background: #e2e8f0; font-family: 'Plus Jakarta Sans', sans-serif; color: #0f172a; }
  .bar { text-align: center; padding: 14px; }
  .bar button { background: #0b1324; color: #fff; border: 0; padding: 10px 18px; border-radius: 10px; font: inherit; font-weight: 600; cursor: pointer; }
  .sheet { width: 297mm; height: 210mm; margin: 0 auto 30px; background: #fff; position: relative; overflow: hidden; box-shadow: 0 20px 60px rgba(0,0,0,.2); }
  .frame { position: absolute; inset: 12mm; border: 2px solid #b45309; border-radius: 6mm; }
  .frame::after { content: ''; position: absolute; inset: 3mm; border: 1px solid #f59e0b; border-radius: 4mm; }
  .corner { position: absolute; width: 90mm; height: 90mm; border-radius: 50%; background: radial-gradient(circle, #fde68a 0, transparent 70%); opacity: .55; }
  .content { position: absolute; inset: 26mm 30mm; text-align: center; display: flex; flex-direction: column; align-items: center; }
  .brand { font-weight: 800; letter-spacing: .3em; font-size: 12pt; color: #b45309; }
  h1 { font-family: 'Playfair Display', serif; font-size: 40pt; margin: 6mm 0 2mm; color: #0b1324; }
  .sub { font-size: 12pt; color: #475569; }
  .name { font-family: 'Playfair Display', serif; font-size: 32pt; margin: 6mm 0 2mm; border-bottom: 1px solid #cbd5e1; padding: 0 12mm 2mm; }
  .stars { color: #f59e0b; font-size: 22pt; letter-spacing: 4px; margin: 4mm 0 1mm; }
  .foot { position: absolute; left: 30mm; right: 30mm; bottom: 24mm; display: flex; justify-content: space-between; align-items: flex-end; font-size: 10pt; }
  .sign { text-align: center; min-width: 60mm; }
  .sign .line { border-top: 1px solid #0f172a; margin-top: 16mm; padding-top: 2mm; font-weight: 700; }
  .no { font-family: monospace; color: #64748b; font-size: 9pt; }
  @media print { body { background: #fff; } .bar { display: none; } .sheet { margin: 0; box-shadow: none; } }
</style></head><body>
<div class="bar"><button onclick="print()">🖨️ Cetak / Simpan PDF</button></div>
<div class="sheet">
  <div class="corner" style="top:-30mm;left:-30mm"></div><div class="corner" style="bottom:-30mm;right:-30mm"></div>
  <div class="frame"></div>
  <div class="content">
    <div class="brand">🛡️ SIAGAEVENT</div>
    <h1>Sertifikat Apresiasi</h1>
    <div class="sub">Diberikan kepada</div>
    <div class="name">${esc(c.full_name)}</div>
    <div class="sub">${esc(c.category_name)}</div>
    <div class="stars">${stars}</div>
    <div style="font-weight:700">Predikat: ${predikat}</div>
    <p style="max-width:200mm;font-size:12pt;line-height:1.6;margin-top:5mm">
      atas dedikasi dan kinerja yang ${predikat.toLowerCase()} dalam bertugas pada event
      <b>“${esc(c.event_name)}”</b> yang diselenggarakan oleh <b>${esc(c.client_org || c.client_name)}</b>
      pada ${D.format(c.start_at)}${D.format(c.start_at) !== D.format(c.end_at) ? ' – ' + D.format(c.end_at) : ''}${c.address ? ', ' + esc(c.address.split(',').slice(0, 3).join(',')) : ''}.
    </p>
    ${c.rating_comment ? `<p style="font-style:italic;color:#475569;max-width:180mm">“${esc(c.rating_comment)}”</p>` : ''}
  </div>
  <div class="foot">
    <div><div class="no">No. ${esc(c.certificate_no)}</div><div class="no">Diterbitkan ${D.format(c.certificate_issued_at)}</div>
      <div class="no">Verifikasi: ${esc(req.protocol + '://' + req.get('host') + req.originalUrl)}</div></div>
    <div class="sign"><div>Penyelenggara</div><div class="line">${esc(c.client_org || c.client_name)}</div></div>
    <div class="sign"><div>Platform</div><div class="line">SiagaEvent</div></div>
  </div>
</div></body></html>`);
  } catch (e) { next(e); }
};
