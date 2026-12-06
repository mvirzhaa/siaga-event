/**
 * Inisialisasi database: buat tabel + data awal + 80 personel dummy.
 *   npm run db:init          -> buat tabel & seed (jika belum ada data)
 *   npm run db:reset         -> HAPUS semua tabel lalu buat ulang + seed
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { pool } = require('../src/db');
const { ensureDatabase } = require('./ensure-db');
const { generateDemoTracks } = require('./demo-tracks');
const { seedDemoPersonnel } = require('./demo-personnel');

const RESET = process.argv.includes('--reset');
const UPLOAD_DIR = path.join(__dirname, '..', 'uploads', 'personnel');

// PRNG deterministik agar data dummy selalu sama
let seed = 20261205;
const rnd = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const between = (a, b) => Math.round(a + rnd() * (b - a));
const sample = (arr, n) => { const c = [...arr]; const out = []; while (out.length < n && c.length) out.push(c.splice(Math.floor(rnd() * c.length), 1)[0]); return out; };

const MALE = ['Ahmad', 'Budi', 'Dedi', 'Eko', 'Fajar', 'Gilang', 'Hendra', 'Irfan', 'Joko', 'Kurniawan', 'Lukman', 'Muhammad',
  'Nanda', 'Oki', 'Putra', 'Rizky', 'Slamet', 'Taufik', 'Ujang', 'Wahyu', 'Yusuf', 'Zainal', 'Agus', 'Bayu', 'Dimas', 'Fikri',
  'Hadi', 'Indra', 'Rahmat', 'Sandi', 'Teguh', 'Arif', 'Asep', 'Dodi', 'Galih', 'Iwan', 'Rudi', 'Yoga', 'Andri', 'Bagus'];
const FEMALE = ['Ani', 'Dewi', 'Fitri', 'Indah', 'Lestari', 'Maya', 'Nur', 'Putri', 'Rina', 'Sari', 'Siti', 'Tuti', 'Wulan',
  'Yuni', 'Ayu', 'Citra', 'Dian', 'Eka', 'Intan', 'Kartika', 'Lia', 'Mega', 'Nisa', 'Ratna', 'Rani', 'Vina'];
const LAST = ['Saputra', 'Pratama', 'Hidayat', 'Nugroho', 'Santoso', 'Wijaya', 'Kusuma', 'Firmansyah', 'Ramadhan', 'Setiawan',
  'Gunawan', 'Hakim', 'Suryadi', 'Permana', 'Maulana', 'Rahayu', 'Lestari', 'Anggraini', 'Wibowo', 'Purnama', 'Sulaiman',
  'Hasan', 'Syahputra', 'Kurnia', 'Fauzi', 'Abdullah', 'Iskandar', 'Mulyadi'];
const CITIES = ['Bogor', 'Jakarta', 'Depok', 'Bekasi', 'Tangerang', 'Sukabumi', 'Cianjur', 'Bandung'];
const STREETS = ['Jl. Pajajaran', 'Jl. KH Sholeh Iskandar', 'Jl. Raya Tajur', 'Jl. Merdeka', 'Jl. Dr. Semeru', 'Jl. Raya Cibinong',
  'Jl. Margonda Raya', 'Jl. Juanda', 'Jl. Raya Dramaga', 'Jl. Siliwangi'];
const BLOOD = ['A', 'B', 'AB', 'O'];
const LANG_FOREIGN = ['Inggris', 'Arab', 'Mandarin', 'Jepang', 'Korea'];
const LEVELS = ['Dasar', 'Menengah', 'Fasih'];

const CATEGORY = {
  security: {
    name: 'Security', color: '#1d4ed8', icon: '🛡️', femaleRate: 0.15,
    edu: [['SMA', 'SMA Negeri'], ['SMK', 'SMK Negeri'], ['D3', 'Politeknik'], ['S1', 'Universitas Ibn Khaldun']],
    majors: ['IPA', 'IPS', 'Teknik Mesin', 'Hukum', 'Administrasi'],
    skills: ['Crowd control', 'Patroli area', 'Pemeriksaan tiket & barang', 'Pengamanan pintu masuk', 'Komunikasi radio HT',
      'Penanganan konflik', 'Prosedur evakuasi', 'Pertolongan pertama', 'Pengoperasian metal detector', 'Pemantauan CCTV',
      'Pengaturan lalu lintas parkir', 'Bela diri dasar'],
    certs: [['Gada Pratama', 'Polri - Baharkam'], ['Gada Madya', 'Polri - Baharkam'], ['Gada Utama', 'Polri - Baharkam'],
      ['K3 Umum', 'Kemnaker RI'], ['Penanggulangan Kebakaran Kelas D', 'Dinas Damkar'], ['First Aid Basic', 'PMI'],
      ['Crowd Management', 'BNSP']],
    jobs: ['Anggota Satpam', 'Komandan Regu Satpam', 'Petugas Keamanan Event', 'Security Supervisor'],
    orgs: ['PT Garda Nusantara', 'PT Bhayangkara Jaya Security', 'Mall Botani Square', 'Stadion Pakansari', 'PT Siaga Prima', 'Universitas Ibn Khaldun'],
    bias: { fisik: 80, komunikasi: 65, disiplin: 82, kesigapan: 78, teknis: 62, kepemimpinan: 58 },
    health: ['Sehat - Layak Tugas Lapangan'],
    rate: [250000, 450000],
  },
  kesehatan: {
    name: 'Tenaga Kesehatan', color: '#dc2626', icon: '⛑️', femaleRate: 0.55,
    edu: [['D3', 'Akademi Keperawatan'], ['S1', 'Universitas Indonesia'], ['S1', 'Universitas Padjadjaran'], ['Profesi', 'Universitas Ibn Khaldun'], ['D3', 'Poltekkes Kemenkes Bandung']],
    majors: ['Keperawatan', 'Kebidanan', 'Kedokteran Umum', 'Ilmu Kesehatan Masyarakat', 'Farmasi'],
    skills: ['Basic Life Support', 'Triage', 'Penanganan luka & perdarahan', 'Evakuasi medis', 'Penanganan pingsan/dehidrasi',
      'Resusitasi jantung paru (RJP)', 'Pemasangan infus', 'Pengoperasian AED', 'Manajemen ambulans', 'Pencatatan rekam medis',
      'Penanganan cedera olahraga', 'Penanganan heat stroke'],
    certs: [['BTCLS', 'HIPGABI'], ['BLS (Basic Life Support)', 'PERKI'], ['ACLS', 'PERKI'], ['STR Perawat', 'KKI / Kemenkes'],
      ['PPGD', 'PMI'], ['Emergency Medical Responder', 'BNSP'], ['Hiperkes', 'Kemnaker RI']],
    jobs: ['Perawat IGD', 'Paramedis Event', 'Tenaga Medis Ambulans', 'Bidan', 'Dokter Jaga'],
    orgs: ['RSUD Kota Bogor', 'RS PMI Bogor', 'RS Azra', 'Klinik Pratama Sehat', 'PMI Kabupaten Bogor', 'Puskesmas Tanah Sareal'],
    bias: { fisik: 65, komunikasi: 78, disiplin: 82, kesigapan: 84, teknis: 85, kepemimpinan: 60 },
    health: ['Sehat - Layak Tugas Lapangan', 'Sehat - Vaksin Lengkap'],
    rate: [350000, 750000],
  },
  bodyguard: {
    name: 'Bodyguard', color: '#111827', icon: '🕶️', femaleRate: 0.1,
    edu: [['SMA', 'SMA Negeri'], ['S1', 'Universitas Pakuan'], ['D3', 'Politeknik'], ['S1', 'Universitas Ibn Khaldun']],
    majors: ['IPA', 'Hukum', 'Ilmu Keolahragaan', 'Manajemen'],
    skills: ['Close protection VIP', 'Defensive driving', 'Analisis ancaman', 'Krav Maga', 'Pencak silat', 'Escort & convoy',
      'Pengamanan jalur keluar darurat', 'Advance survey lokasi', 'Komunikasi radio terenkripsi', 'Pertolongan pertama taktis',
      'Pengamanan artis & tamu VIP', 'Surveillance detection'],
    certs: [['VIP Protection Specialist', 'BNSP'], ['Gada Madya', 'Polri - Baharkam'], ['Defensive Driving', 'Safety Driving Center'],
      ['Krav Maga Level 2', 'Krav Maga Indonesia'], ['Sabuk Hitam Pencak Silat', 'IPSI'], ['Tactical First Aid', 'PMI']],
    jobs: ['Bodyguard Artis', 'Close Protection Officer', 'Pengawal Pribadi Eksekutif', 'Team Leader Pengamanan VIP'],
    orgs: ['PT Elite Protection', 'Manajemen Artis Nusantara', 'PT Garda Eksekutif', 'Kedutaan Besar (kontrak)', 'PT Siaga Prima'],
    bias: { fisik: 88, komunikasi: 66, disiplin: 85, kesigapan: 86, teknis: 70, kepemimpinan: 66 },
    health: ['Sehat - Layak Tugas Lapangan'],
    rate: [600000, 1500000],
  },
  kebersihan: {
    name: 'Kebersihan', color: '#0d9488', icon: '🧹', femaleRate: 0.45,
    edu: [['SMP', 'SMP Negeri'], ['SMA', 'SMA Negeri'], ['SMK', 'SMK Negeri'], ['D3', 'Politeknik']],
    majors: ['-', 'IPS', 'Tata Boga', 'Teknik Lingkungan'],
    skills: ['Pemilahan sampah organik/anorganik', 'Pembersihan area publik', 'Pengelolaan toilet portabel', 'Pengoperasian mesin floor scrubber',
      'Penanganan limbah B3 ringan', 'Penanganan tumpahan', 'Kebersihan area makanan', 'Pengangkutan sampah', 'Bank sampah',
      'Penyemprotan disinfektan'],
    certs: [['K3 Kebersihan', 'Kemnaker RI'], ['Pengelolaan Sampah Terpadu', 'DLH Kota Bogor'], ['Cleaning Service Profesional', 'BNSP'],
      ['Penanganan Limbah B3', 'KLHK'], ['Hygiene Sanitasi', 'Dinkes']],
    jobs: ['Petugas Kebersihan Event', 'Cleaning Service', 'Koordinator Kebersihan', 'Petugas Bank Sampah'],
    orgs: ['PT Bersih Lestari', 'DLH Kota Bogor', 'Mall Botani Square', 'ISS Indonesia (kontrak)', 'Universitas Ibn Khaldun'],
    bias: { fisik: 74, komunikasi: 60, disiplin: 80, kesigapan: 70, teknis: 64, kepemimpinan: 45 },
    health: ['Sehat - Layak Tugas Lapangan'],
    rate: [150000, 250000],
  },
};

function avatarSVG(name, color, female) {
  // avatar bergaya neon: latar hitam, siluet bergaris biru menyala
  const initials = name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const hair = female
    ? '<path d="M64 74c-2-34 74-34 72 0v26" fill="none" stroke="#00e5ff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'
    : '<path d="M68 62c10-22 54-22 64 0" fill="none" stroke="#00e5ff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
<defs><radialGradient id="g" cx="50%" cy="40%" r="70%"><stop offset="0" stop-color="#062a3c"/><stop offset="1" stop-color="#01060c"/></radialGradient>
<filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
<rect width="200" height="200" rx="8" fill="url(#g)"/>
<g filter="url(#glow)" fill="none" stroke="#00e5ff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
<circle cx="100" cy="80" r="34"/>${hair}
<path d="M34 196c4-42 34-62 66-62s62 20 66 62"/>
<path d="M100 134v18" stroke="${color === '#111827' ? '#ffffff' : color}" stroke-width="4"/>
</g>
<text x="100" y="182" font-family="Arial" font-weight="700" font-size="24" fill="#bff8ff" text-anchor="middle" filter="url(#glow)">${initials}</text>
</svg>`;
}

async function run() {
  await ensureDatabase();
  const db = await pool.connect();
  try {
    if (RESET) {
      console.log('⚠  Menghapus seluruh tabel...');
      await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    }
    await db.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
    console.log('✓ Skema dibuat');

    const already = await db.query(`SELECT COUNT(*)::int AS n FROM users WHERE role='admin'`);
    if (already.rows[0].n > 0 && !RESET) {
      console.log('Data awal sudah ada — lewati seeding. Gunakan "npm run db:reset" untuk mengulang dari awal.');
      return;
    }

    await db.query('BEGIN');

    // ---- Master ----
    const settings = {
      signup_bonus: 0,
      token_price: 1000,
      payment_info: { bank: 'Bank Syariah Indonesia (BSI)', account_no: '7123456789', account_name: 'PT Siaga Event Nusantara',
        qris_note: 'Scan QRIS di kasir / aplikasi bank', ewallet: 'OVO / GoPay / DANA 0812-0000-0000' },
    };
    for (const [k, v] of Object.entries(settings)) {
      await db.query('INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value', [k, JSON.stringify(v)]);
    }
    await db.query(`INSERT INTO event_sizes (code, label, token_cost, description, sort_order) VALUES
      ('kecil','Kecil',20,'Hingga ± 500 peserta',1),
      ('sedang','Sedang',50,'± 500 – 5.000 peserta',2),
      ('besar','Besar',100,'Lebih dari 5.000 peserta',3)
      ON CONFLICT (code) DO NOTHING`);
    for (const [n, i] of [['Konser', '🎤'], ['Olahraga', '⚽'], ['Keagamaan', '🕌'], ['Seminar / Konferensi', '🎓'],
      ['Pameran / Expo', '🏛️'], ['Festival', '🎪'], ['Pernikahan', '💍'], ['Kunjungan VIP', '🎖️']]) {
      await db.query('INSERT INTO event_types (name, icon) VALUES ($1,$2) ON CONFLICT (name) DO NOTHING', [n, i]);
    }
    for (const [code, c] of Object.entries(CATEGORY)) {
      await db.query('INSERT INTO personnel_categories (code, name, color, icon) VALUES ($1,$2,$3,$4) ON CONFLICT (code) DO NOTHING',
        [code, c.name, c.color, c.icon]);
    }
    for (const [i, [n, t, b, p]] of [['Starter', 50, 0, 50000], ['Basic', 100, 10, 100000], ['Pro', 250, 30, 240000],
      ['Business', 500, 75, 475000], ['Enterprise', 1000, 200, 900000]].entries()) {
      await db.query('INSERT INTO topup_packages (name, tokens, bonus, price, sort_order) VALUES ($1,$2,$3,$4,$5)', [n, t, b, p, i]);
    }

    // ---- Akun ----
    const adminHash = await bcrypt.hash('admin123', 10);
    const clientHash = await bcrypt.hash('client123', 10);
    const personHash = await bcrypt.hash('personel123', 10);
    await db.query(`INSERT INTO users (name, email, password_hash, role, phone, organization)
                    VALUES ('Administrator','admin@siagaevent.id',$1,'admin','0811-0000-0001','SiagaEvent')`, [adminHash]);
    const client = await db.query(`INSERT INTO users (name, email, password_hash, role, phone, organization)
                    VALUES ('Panitia Demo','client@siagaevent.id',$1,'client','0812-3456-7890','EO Kampus UIKA') RETURNING id`, [clientHash]);
    const clientId = client.rows[0].id;
    await db.query(`UPDATE users SET credit_balance=400 WHERE id=$1`, [clientId]);
    await db.query(`INSERT INTO credit_transactions (user_id, amount, type, description, balance_after)
                    VALUES ($1,400,'bonus','Saldo awal akun demo',400)`, [clientId]);

    // ---- 80 personel dummy (20 per kategori) ----
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    const personnelIds = {};
    const usedNames = new Set();
    for (const [code, c] of Object.entries(CATEGORY)) {
      personnelIds[code] = [];
      for (let i = 1; i <= 20; i++) {
        const female = rnd() < c.femaleRate;
        let name;
        do { name = `${pick(female ? FEMALE : MALE)} ${pick(LAST)}`; } while (usedNames.has(name));
        usedNames.add(name);
        const num = String(i).padStart(2, '0');
        const email = `${code}${num}@siagaevent.id`;
        const birthYear = between(1980, 2003);
        const [eduLevel, eduInst] = pick(c.edu);
        const height = female ? between(152, 172) : between(165, code === 'bodyguard' ? 192 : 185);
        const bmi = between(20, code === 'bodyguard' ? 27 : 25);
        const weight = Math.round(bmi * (height / 100) ** 2);
        const expYears = Math.max(1, Math.min(2026 - birthYear - 18, between(1, 15)));
        const scores = {};
        for (const [k, base] of Object.entries(c.bias)) scores[k] = Math.max(35, Math.min(98, base + between(-15, 12) + Math.round(expYears / 2)));
        const langs = [{ lang: 'Indonesia', level: 'Fasih' }];
        if (rnd() < 0.5) langs.push({ lang: 'Sunda', level: pick(LEVELS) });
        if (rnd() < (code === 'bodyguard' || code === 'kesehatan' ? 0.8 : 0.4)) langs.push({ lang: pick(LANG_FOREIGN), level: pick(LEVELS) });

        const photoFile = `seed-${code}-${num}.svg`;
        fs.writeFileSync(path.join(UPLOAD_DIR, photoFile), avatarSVG(name, c.color, female));

        const u = await db.query(`INSERT INTO users (name, email, password_hash, role, phone) VALUES ($1,$2,$3,'personnel',$4) RETURNING id`,
          [name, email, personHash, `08${between(11, 99)}-${between(1000, 9999)}-${between(1000, 9999)}`]);
        const p = await db.query(
          `INSERT INTO personnel (user_id, category, full_name, nik, gender, birth_place, birth_date, phone, address, photo,
             education_level, education_institution, education_major, graduation_year, height_cm, weight_kg, blood_type,
             health_status, medical_notes, last_health_check, skills, languages, experience_years, scores, bio, daily_rate)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26) RETURNING id`,
          [u.rows[0].id, code, name, `3201${String(between(10, 99))}${String(between(100000, 999999))}${String(between(1000, 9999))}`,
            female ? 'P' : 'L', pick(CITIES), `${birthYear}-${String(between(1, 12)).padStart(2, '0')}-${String(between(1, 28)).padStart(2, '0')}`,
            `08${between(11, 99)}-${between(1000, 9999)}-${between(1000, 9999)}`,
            `${pick(STREETS)} No. ${between(1, 200)}, ${pick(CITIES)}`, `/uploads/personnel/${photoFile}`,
            eduLevel, `${eduInst}${eduInst.endsWith('Negeri') ? ' ' + between(1, 10) + ' ' + pick(CITIES) : ''}`,
            pick(c.majors), Math.min(2025, birthYear + (eduLevel === 'SMP' ? 15 : eduLevel.startsWith('S') || eduLevel === 'D3' ? 22 : 18)),
            height, weight, pick(BLOOD), pick(c.health), rnd() < 0.2 ? 'Riwayat alergi ringan (debu)' : null,
            `2026-${String(between(6, 11)).padStart(2, '0')}-${String(between(1, 28)).padStart(2, '0')}`,
            sample(c.skills, between(3, 6)), JSON.stringify(langs), expYears, JSON.stringify(scores),
            `${c.name} berpengalaman ${expYears} tahun, terbiasa bertugas di event skala ${pick(['kecil hingga besar', 'menengah', 'nasional'])}.`,
            Math.round(between(c.rate[0], c.rate[1]) / 25000) * 25000]);
        const pid = p.rows[0].id;
        personnelIds[code].push({ id: pid, userId: u.rows[0].id });
        for (const [cn, issuer] of sample(c.certs, between(1, 3))) {
          await db.query('INSERT INTO personnel_certificates (personnel_id, name, issuer, year) VALUES ($1,$2,$3,$4)',
            [pid, cn, issuer, between(Math.max(2010, birthYear + 19), 2026)]);
        }
        let y = 2026 - expYears;
        for (let k = 0; k < between(1, 3) && y < 2026; k++) {
          const end = Math.min(2026, y + between(1, 5));
          await db.query(`INSERT INTO personnel_experiences (personnel_id, title, organization, year_start, year_end, description)
                          VALUES ($1,$2,$3,$4,$5,$6)`,
            [pid, pick(c.jobs), pick(c.orgs), y, end === 2026 ? null : end, `Bertugas sebagai ${c.name.toLowerCase()} pada berbagai kegiatan.`]);
          y = end;
        }
      }
    }
    console.log('✓ 80 personel dummy dibuat (20 per kategori)');

    // ---- Event demo + peta operasi ----
    const start = new Date(); start.setDate(start.getDate() + 7); start.setHours(16, 0, 0, 0);
    const end = new Date(start); end.setHours(23, 0, 0, 0);
    const type = await db.query(`SELECT id FROM event_types WHERE name='Konser'`);
    const lat = -6.59388, lng = 106.79853; // Lapangan Sempur, Bogor
    const ev = await db.query(
      `INSERT INTO events (client_id, name, description, start_at, end_at, lat, lng, address, type_id, size_code, token_cost)
       VALUES ($1,'Konser Amal Kampus 2026','Konser amal penggalangan dana beasiswa — contoh data demo.',$2,$3,$4,$5,
               'Lapangan Sempur, Kota Bogor, Jawa Barat',$6,'besar',100) RETURNING id`,
      [clientId, start, end, lat, lng, type.rows[0].id]);
    const eventId = ev.rows[0].id;
    await db.query(`UPDATE users SET credit_balance=300 WHERE id=$1`, [clientId]);
    await db.query(`INSERT INTO credit_transactions (user_id, amount, type, ref_id, description, balance_after)
                    VALUES ($1,-100,'event',$2,'Pembuatan event "Konser Amal Kampus 2026" (Besar)',300)`, [clientId, eventId]);

    const pt = (dLat, dLng) => ({ type: 'Point', coordinates: [lng + dLng, lat + dLat] });
    const addF = async (kind, name, category, color, geometry, props = {}) => (await db.query(
      `INSERT INTO map_features (event_id, kind, name, category, color, geometry, props) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [eventId, kind, name, category, color, geometry, props])).rows[0].id;
    const stage = await addF('pin', 'Panggung Utama', 'panggung', '#9333ea', pt(0.0006, 0.0002));
    const gate = await addF('pin', 'Gerbang Utama (Pintu Masuk)', 'pintu_masuk', '#16a34a', pt(-0.0011, -0.0007));
    const sec1 = await addF('pin', 'Pos Keamanan 1', 'pos_keamanan', '#1d4ed8', pt(-0.0008, -0.0004));
    const sec2 = await addF('pin', 'Pos Keamanan 2 (Belakang Panggung)', 'pos_keamanan', '#1d4ed8', pt(0.0009, 0.0006));
    const med = await addF('pin', 'Pos Medis', 'pos_medis', '#dc2626', pt(-0.0002, 0.0008));
    await addF('pin', 'Tenant Kuliner A', 'pos_tenant', '#ea580c', pt(-0.0004, -0.0009));
    await addF('pin', 'Tenant Kuliner B', 'pos_tenant', '#ea580c', pt(-0.0001, -0.0010));
    const exitP = await addF('pin', 'Titik Kumpul Evakuasi', 'titik_kumpul', '#ca8a04', pt(-0.0013, 0.0010));
    await addF('pin', 'Pos Kebersihan', 'kebersihan', '#0d9488', pt(0.0002, -0.0008));
    await addF('zone', 'Area Penonton (Festival)', null, '#f59e0b', {
      type: 'Polygon', coordinates: [[[lng - 0.0006, lat - 0.0003], [lng + 0.0007, lat - 0.0003], [lng + 0.0007, lat + 0.0004],
        [lng - 0.0006, lat + 0.0004], [lng - 0.0006, lat - 0.0003]]] }, { linked_pin_ids: [stage, sec1, sec2, med], opacity: 0.2 });
    await addF('zone', 'Zona Kuliner', null, '#ea580c', {
      type: 'Polygon', coordinates: [[[lng - 0.0012, lat - 0.0006], [lng - 0.0007, lat - 0.0006], [lng - 0.0007, lat + 0.0001],
        [lng - 0.0012, lat + 0.0001], [lng - 0.0012, lat - 0.0006]]] }, { linked_pin_ids: [], opacity: 0.25 });
    const gp = pt(-0.0011, -0.0007).coordinates, sp = pt(0.0006, 0.0002).coordinates, ep = pt(-0.0013, 0.0010).coordinates;
    await addF('route', 'Jalur Masuk Penonton', null, '#16a34a',
      { type: 'LineString', coordinates: [gp, [lng - 0.0006, lat - 0.0005], [lng - 0.0001, lat - 0.0002], sp] },
      { from_id: gate, to_id: stage, mode: 'manual', animated: true, speed: 700, weight: 6 });
    await addF('route', 'Jalur Evakuasi Darurat', null, '#dc2626',
      { type: 'LineString', coordinates: [sp, [lng + 0.0004, lat + 0.0007], [lng - 0.0005, lat + 0.0010], ep] },
      { from_id: stage, to_id: exitP, mode: 'manual', animated: true, speed: 400, weight: 7 });
    await addF('cctv', 'CCTV Gerbang Utama', null, '#0f172a', pt(-0.00105, -0.0005),
      { stream_url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8', stream_type: 'hls' });
    await addF('cctv', 'CCTV Panggung', null, '#0f172a', pt(0.0007, -0.0001),
      { stream_url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8', stream_type: 'hls' });

    // hiring contoh: beberapa sudah menerima & ditempatkan, beberapa masih menunggu (tawar-menawar)
    const rateOf = async (pid) => (await db.query('SELECT daily_rate FROM personnel WHERE id=$1', [pid])).rows[0].daily_rate;
    const hire = async (evId, p, status, post, extra = {}) => {
      const rate = extra.rate || await rateOf(p.id);
      const h = await db.query(
        `INSERT INTO hires (event_id, personnel_id, client_id, status, message, post_feature_id, responded_at,
                            initiated_by, offered_rate, agreed_rate, turn, rating, rating_comment, rated_at, certificate_no, certificate_issued_at)
         VALUES ($1,$2,$3,$4,'Mohon bantuan pengamanan event kami.',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
        [evId, p.id, clientId, status, post || null, status === 'pending' ? null : new Date(), extra.by || 'client', rate,
          status === 'accepted' ? rate : null, status === 'pending' ? (extra.by === 'personnel' ? 'client' : 'personnel') : null,
          extra.rating || null, extra.comment || null, extra.rating ? new Date() : null, extra.cert || null, extra.cert ? new Date() : null]);
      await db.query(`INSERT INTO hire_offers (hire_id, by_role, action, amount) VALUES ($1,$2,'offer',$3)`, [h.rows[0].id, extra.by || 'client', rate]);
      if (status === 'accepted') await db.query(`INSERT INTO hire_offers (hire_id, by_role, action, amount) VALUES ($1,'personnel','accept',$2)`, [h.rows[0].id, rate]);
      return h.rows[0].id;
    };
    await hire(eventId, personnelIds.security[0], 'accepted', sec1);
    await hire(eventId, personnelIds.security[1], 'accepted', sec2);
    await hire(eventId, personnelIds.security[2], 'accepted', gate);
    await hire(eventId, personnelIds.kesehatan[0], 'accepted', med);
    await hire(eventId, personnelIds.bodyguard[0], 'accepted', stage);
    await hire(eventId, personnelIds.security[3], 'pending');
    await hire(eventId, personnelIds.kebersihan[0], 'pending', null, { by: 'personnel', rate: 200000 });

    // ---- Event yang SEDANG BERLANGSUNG (untuk mencoba mode on-duty di aplikasi mobile) ----
    const nowStart = new Date(Date.now() - 60 * 60 * 1000), nowEnd = new Date(Date.now() + 8 * 3600 * 1000);
    const fType = await db.query(`SELECT id FROM event_types WHERE name='Festival'`);
    const lat2 = -6.60165, lng2 = 106.80463; // sekitar Kebun Raya / Jl. Juanda, Bogor
    const ev2 = await db.query(
      `INSERT INTO events (client_id, name, description, start_at, end_at, lat, lng, address, type_id, size_code, token_cost, attendance_radius_m)
       VALUES ($1,'Festival Kuliner Bogor (Sedang Berlangsung)','Contoh event yang sedang berjalan untuk uji aplikasi mobile.',
               $2,$3,$4,$5,'Jl. Ir. H. Juanda, Kota Bogor, Jawa Barat',$6,'sedang',50,300) RETURNING id`,
      [clientId, nowStart, nowEnd, lat2, lng2, fType.rows[0].id]);
    const e2 = ev2.rows[0].id;
    await db.query(`UPDATE users SET credit_balance=250 WHERE id=$1`, [clientId]);
    await db.query(`INSERT INTO credit_transactions (user_id, amount, type, ref_id, description, balance_after)
                    VALUES ($1,-50,'event',$2,'Pembuatan event "Festival Kuliner Bogor" (Sedang)',250)`, [clientId, e2]);
    const p2 = (dLat, dLng) => ({ type: 'Point', coordinates: [lng2 + dLng, lat2 + dLat] });
    const add2 = async (kind, name, category, color, geometry, props = {}) => (await db.query(
      `INSERT INTO map_features (event_id, kind, name, category, color, geometry, props) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [e2, kind, name, category, color, geometry, props])).rows[0].id;
    const fGate = await add2('pin', 'Gerbang Festival', 'pintu_masuk', '#16a34a', p2(-0.0006, -0.0006));
    const fSec = await add2('pin', 'Pos Keamanan Utama', 'pos_keamanan', '#1d4ed8', p2(-0.0003, -0.0002));
    const fMed = await add2('pin', 'Pos Medis', 'pos_medis', '#dc2626', p2(0.0003, 0.0004));
    await add2('pin', 'Deretan Tenant', 'pos_tenant', '#ea580c', p2(0.0001, -0.0003));
    const fKumpul = await add2('pin', 'Titik Kumpul', 'titik_kumpul', '#ca8a04', p2(0.0007, 0.0007));
    await add2('zone', 'Area Festival', null, '#f59e0b', { type: 'Polygon', coordinates: [[[lng2 - 0.0008, lat2 - 0.0008],
      [lng2 + 0.0008, lat2 - 0.0008], [lng2 + 0.0008, lat2 + 0.0008], [lng2 - 0.0008, lat2 + 0.0008], [lng2 - 0.0008, lat2 - 0.0008]]] },
    { linked_pin_ids: [fGate, fSec, fMed, fKumpul], opacity: 0.15 });
    await add2('route', 'Jalur Evakuasi', null, '#dc2626', { type: 'LineString', coordinates: [p2(-0.0003, -0.0002).coordinates,
      [lng2 + 0.0002, lat2 + 0.0001], [lng2 + 0.0005, lat2 + 0.0005], p2(0.0007, 0.0007).coordinates] },
    { from_id: fSec, to_id: fKumpul, mode: 'manual', animated: true, speed: 400, weight: 7 });
    await add2('cctv', 'CCTV Gerbang', null, '#0f172a', p2(-0.00055, -0.0004),
      { stream_url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8', stream_type: 'hls' });
    const dutyHire = await hire(e2, personnelIds.security[0], 'accepted', fSec);
    await hire(e2, personnelIds.kesehatan[1], 'accepted', fMed);
    await db.query(`INSERT INTO special_tasks (event_id, hire_id, title, task_type, subject_name, description, feature_id)
                    VALUES ($1,$2,'Kawal Walikota saat sambutan','kawal_vip','Bpk. Walikota Bogor',
                            'Dampingi dari gerbang menuju panggung, pastikan jalur steril. Koordinasi via chat.',$3)`, [e2, dutyHire, fGate]);

    // jejak GPS simulasi agar fitur "Putar Ulang Rute" langsung bisa dicoba
    const nTrack = await generateDemoTracks(db, e2);
    console.log(`✓ ${nTrack} titik jejak live tracking simulasi`);

    // ---- Event yang sudah SELESAI + rating & sertifikat otomatis ----
    const pastS = new Date(Date.now() - 20 * 86400e3), pastE = new Date(pastS.getTime() + 6 * 3600e3);
    const rType = await db.query(`SELECT id FROM event_types WHERE name='Keagamaan'`);
    const ev3 = await db.query(
      `INSERT INTO events (client_id, name, start_at, end_at, lat, lng, address, type_id, size_code, token_cost, status)
       VALUES ($1,'Tabligh Akbar UIKA 2026',$2,$3,-6.55905,106.78785,'Universitas Ibn Khaldun, Kota Bogor',$4,'sedang',0,'selesai') RETURNING id`,
      [clientId, pastS, pastE, rType.rows[0].id]);
    await hire(ev3.rows[0].id, personnelIds.security[0], 'accepted', null,
      { rating: 5, comment: 'Sigap dan komunikatif, pengamanan berjalan lancar.', cert: 'SE/2026/00001/DEMO01' });
    await hire(ev3.rows[0].id, personnelIds.security[4], 'accepted', null, { rating: 3, comment: 'Cukup baik.' });

    // ---- Data demo lengkap untuk 1 personel (security01): presensi, scan QR, laporan, chat, tawar-menawar, dll ----
    const demo = await seedDemoPersonnel(db);
    console.log(`✓ Data demo lengkap security01: ${demo.tracks} titik tracking, ${demo.scans} scan QR, laporan, panic, tugas, chat, tawar-menawar`);

    // ---- Voucher demo (event gratis) ----
    const adminRow = await db.query(`SELECT id FROM users WHERE role='admin' LIMIT 1`);
    await db.query(
      `INSERT INTO vouchers (code, note, size_code, max_uses, created_by) VALUES
         ('DEMO-GRATIS', 'Voucher demo — semua ukuran, 5x pakai', NULL, 5, $1),
         ('DEMO-BESAR', 'Voucher demo — khusus ukuran Besar, sekali pakai', 'besar', 1, $1)`, [adminRow.rows[0].id]);
    console.log('✓ Voucher demo: DEMO-GRATIS (semua ukuran, 5x), DEMO-BESAR (ukuran besar, 1x)');

    await db.query('COMMIT');
    console.log('✓ Event demo + peta operasi dibuat');
    console.log('\nAkun login:');
    console.log('  Admin    : admin@siagaevent.id / admin123');
    console.log('  Client   : client@siagaevent.id / client123');
    console.log('  Personel : security01@siagaevent.id ... kebersihan20@siagaevent.id / personel123');
    console.log('  Voucher  : DEMO-GRATIS, DEMO-BESAR (dipakai di form Buat Event)');
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    console.error('Gagal:', e.message);
    process.exitCode = 1;
  } finally {
    db.release();
    await pool.end();
  }
}

run();
