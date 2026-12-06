# SiagaEvent — Platform Keamanan Event

Dua aplikasi yang saling terhubung:

| Bagian | Teknologi | Pengguna |
|---|---|---|
| **Website** (`/`) | Node.js (Express 5) + PostgreSQL + Socket.IO, front-end HTML/JS + Leaflet | Client (EO), Admin, Personel |
| **Aplikasi mobile** (`/mobile`) | React Native (Expo SDK 58) | Personel |

Tema tampilan: **Neon Grid** — dasar hitam, garis biru menyala, sudut membulat 4–8 px.

---

## 1. Menjalankan website (Windows)

Prasyarat: Node.js 20+ dan PostgreSQL 14+.

```powershell
cd siaga-event
npm install
copy .env.example .env        # lalu sesuaikan PGPASSWORD, JWT_SECRET, dll
# buat database kosong "siaga_event" (pgAdmin / psql)
npm run db:reset              # buat tabel + data awal + 80 personel dummy
npm start                     # http://localhost:3000
```

`npm run db:init` hanya membuat tabel yang belum ada (tidak menghapus data).
`npm run db:reset` **menghapus semua data** lalu mengisi ulang data demo.

### Akun demo
| Peran | Email | Password |
|---|---|---|
| Admin | admin@siagaevent.id | admin123 |
| Client | client@siagaevent.id | client123 |
| Personel | security01 … security20, kesehatan01…20, bodyguard01…20, kebersihan01…20 `@siagaevent.id` | personel123 |

Voucher demo: `DEMO-GRATIS` (semua ukuran, 5× pakai) dan `DEMO-BESAR` (khusus ukuran Besar, 1× pakai) — coba di *Buat Event* sebagai client.

Data demo: 3 event — *Konser Amal* (akan datang), *Festival Kuliner* (**sedang berlangsung**, `security01` on duty → cocok untuk mencoba mode on-duty di HP), *Tabligh Akbar* (selesai, sudah dirating + sertifikat).

### Data demo lengkap satu personel + live tracking

Semua fitur bisa dicoba dari satu akun: **`security01@siagaevent.id` / `personel123`** (Dedi Permana) bersama client demo.

| Yang tersedia | Di mana melihatnya |
|---|---|
| Event **Festival Kuliner** sedang berlangsung, live tracking aktif, jejak GPS (1 titik / ±5 m) | Client → Kelola Event → Peta Operasi / Putar Ulang Rute; Admin → Monitoring Live; Mobile → mode On Duty |
| Presensi masuk hari ini (belum keluar) + 2 hari presensi lengkap | Client → tab Presensi & Scan QR; Mobile → Presensi |
| 11 scan QR di pin (waktu, ID, nama tercatat) | Client → tab Presensi & Scan QR |
| 3 laporan kejadian berfoto (baru / ditangani / selesai), 1 panic yang sudah ditangani | Client → tab Laporan & Darurat; Mobile → Lapor |
| 4 tugas khusus (aktif, dikonfirmasi, selesai) | Client → Tugas Khusus; Mobile → Tugas |
| Chat (teks, foto, lokasi) + riwayat telepon/video, sebagian belum dibaca | Chat di web & mobile |
| 2 event selesai (Tabligh Akbar, Seminar Nasional) dengan jejak untuk **Putar Ulang Rute**, rating ★5 dan ★4 → **2 sertifikat** | Client → Putar Ulang Rute; Mobile/Web personel → Profil |
| **Pentas Seni**: tawar-menawar tarif berjalan (Rp300rb → 350rb → 325rb), giliran personel menjawab | Mobile → Tawaran; Web personel `/personel/` |
| **Bazar UMKM**: rekrutmen terbuka, belum dilamar → coba "Apply" + tawarkan tarif | Mobile → Event Terdekat |
| **Jalan Sehat**: lamaran personel menunggu jawaban client | Client → Kelola Event → Personel |
| Notifikasi (sebagian belum dibaca) untuk personel dan client | Ikon lonceng |

**Menggerakkan posisi personel secara live** (seperti HP yang berjalan di lokasi). Server harus sedang jalan:

```
npm run demo:live                       # security01 berpatroli antar pin, 1 titik tiap 1,5 detik
npm run demo:live -- --interval=800 --step=8
```

Buka peta client (Kelola Event → Peta Operasi) atau Admin → Monitoring Live: penanda personel bergerak real-time dan jejaknya tersimpan untuk Putar Ulang Rute. Hentikan dengan Ctrl+C.

**Mengisi ulang data demo ini tanpa menghapus data lain:** `npm run demo:personel`. Perintah ini juga membuat Festival Kuliner **berlangsung lagi** (mulai 1 jam lalu, selesai 8 jam lagi) — berguna bila event demo sudah lewat. Notifikasi akun security01 dan client demo ikut direset.


### Pengaturan `.env`
| Kunci | Fungsi |
|---|---|
| `TOPUP_AUTO_APPROVE` | `true` = top up langsung masuk (demo); `false` = menunggu verifikasi admin |
| `GEOCODER_UA` | User-Agent untuk Nominatim (alamat dari titik peta) — wajib diisi email instansi |
| `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` | Opsional. Server TURN (mis. coturn) agar telepon/video tetap tersambung di jaringan seluler/NAT ketat |
| `COOKIE_SECURE` | `true` bila sudah memakai HTTPS |

Peta memakai **Leaflet + OpenStreetMap** (web & mobile, tanpa API key). Pilihan peta dasar: *OSM Neon (gelap)* (default), OpenStreetMap asli, OSM Humanitarian, CARTO Gelap, Satelit Esri — pilihan terakhir diingat browser. Pastikan jaringan mengizinkan `tile.openstreetmap.org`.
Layanan eksternal lain: Nominatim (alamat), routing.openstreetmap.de (rute ikut jalan; bila gagal otomatis garis lurus).

`npm run demo:tracks -- <event_id> --replace` membuat jejak GPS simulasi (patroli antar pin) untuk mencoba fitur Putar Ulang Rute tanpa berjalan sungguhan.

---

## 2. Fitur website

**Client**
- Daftar/login, **Event Saya** (kartu), buat/edit event: nama, waktu, lokasi via **pin titik tengah peta** (alamat muncul otomatis), jenis (bisa ditambah), ukuran, foto, dokumen, buka lamaran, radius presensi.
- **Kredit token**: kecil 20, sedang 50, besar 100 (diatur admin). Naik ukuran = bayar selisih. **Top up** paket/custom + bukti bayar.
- **Kode voucher**: di form *Buat Event* isi kolom *Kode voucher* → event dibuat **gratis tanpa memotong token** (tercatat di mutasi token dengan nilai 0). Voucher bisa dibatasi ukuran event, kuota, dan masa berlaku.
- **Peta operasi**: pin/pos (11 kategori), zona polygon yang terhubung ke pin, rute (ikut jalan / gambar manual / garis lurus) dengan warna & **animasi aliran** asal → tujuan, CCTV live (HLS/MJPEG/YouTube/iframe), **QR per pin** + cetak semua QR.
- **Personel**: katalog 4 kategori, detail lengkap + **spider chart**, **hire dengan tawaran tarif harian & tawar-menawar**, lamaran dari personel, penempatan ke pos, **perintah menuju titik** dengan rute, **tugas khusus** (kawal VIP, jaga objek, dll).
- **Putar ulang rute** (tab *⏯️ Putar Ulang Rute*): setiap pergerakan personel (tiap 5 m) disimpan dan bisa diputar seperti video — play/pause, geser timeline, mundur/maju 1 menit, kecepatan 1×–300×, jejak penuh / ekor 5–15 menit, kamera mengikuti personel, lewati jeda diam, penanda kejadian (scan QR, laporan, panic, perintah, presensi) pada timeline & peta, mode **LIVE**, dan unduh **CSV**. Pintasan: spasi = play/pause, ← → = mundur/maju.
- **Laporan kejadian & panic** (alarm + sirene), **presensi harian**, **log scan QR**, jejak live tracking 3 jam, **chat + telepon/video call via internet**, **rating 1–5** → rating ≥ 4 otomatis menerbitkan **sertifikat** (halaman publik `/sertifikat/<nomor>` siap cetak/PDF).

**Admin** — dashboard, **Monitoring Live** (semua personel on duty, status tracking, panic, laporan), CRUD personel dengan data wajib lengkap (pendidikan, foto, kesehatan, keahlian, sertifikat, pengalaman, bahasa, postur/berat, skor radar), verifikasi top up, **voucher event gratis** (generate 1–200 kode sekaligus atau kode kustom, kuota pakai, ukuran, kedaluwarsa, nonaktifkan, riwayat pemakaian, unduh CSV), client & saldo, semua event, pengaturan biaya/paket/jenis event.

**Personel (web)** — tawaran & negosiasi, peta tugas, profil + sertifikat.

---

## 3. Aplikasi mobile personel (`/mobile`)

```powershell
cd mobile
npm install
npx expo prebuild            # membuat folder android/ios (perlu untuk WebRTC & background location)
npx expo run:android         # atau build via EAS: eas build -p android --profile development
```

- Peta memakai Leaflet + OpenStreetMap di dalam WebView — **tidak perlu Google Maps API key**. Aset Leaflet sudah dibundel (`src/vendor/leaflet-assets.js`, buat ulang dengan `node scripts/build-leaflet-assets.js`).
- Alamat server default ada di `app.json → extra.defaultServerUrl`; bisa diubah di layar login (⚙ Server). Gunakan IP LAN PC (mis. `http://192.168.1.10:3000`), bukan `localhost`.
- Expo Go dapat dipakai untuk mencoba sebagian besar fitur, **kecuali** telepon/video (perlu development build) dan tracking latar belakang.

**Fitur**
- Login akun yang dibuat admin.
- **Mode ON DUTY** (otomatis saat bertugas: 3 jam sebelum s.d. 2 jam setelah event): halaman khusus event itu saja — peta titik penting, zona, rute beranimasi, perintah aktif; **live tracking on/off** (kirim GPS setiap bergerak **5 meter**, tetap jalan di latar belakang); **panic button** (tahan 2 detik); **lapor kejadian** (kategori, keparahan, deskripsi, ≤5 foto, lokasi otomatis); **tugas khusus**; **presensi masuk/keluar** hanya dalam radius event (+ selfie); **scan QR titik**; chat/telepon/video dengan client.
- **Mode tidak bertugas**: tawaran & negosiasi tarif (setuju / tawar / tolak), **event terdekat** (radius 5–150 km) dan **apply** dengan menawarkan biaya harian, chat, profil + spider chart + **sertifikat**.

Folder `mobile/web-preview` dan alias di `metro.config.js` hanya untuk pratinjau/screenshot di browser; build Android/iOS memakai modul asli.

---

## 4. Struktur

```
server.js                 # Express + Socket.IO
db/schema.sql             # 24 tabel (+ migrasi idempoten: npm run db:init aman dijalankan di DB lama)
scripts/init-db.js        # skema + seed (80 personel dummy)
  demo-personnel.js       # data demo lengkap 1 personel  (npm run demo:personel)
  demo-live.js            # simulasi live tracking via API  (npm run demo:live)
src/
  routes/auth|meta|geo|events|operations|credits|portal|admin|chat|notifications.js
  negotiation.js          # logika tawar-menawar
  vouchers.js             # kode voucher: generate, validasi, pemakaian
  calls.js                # signaling WebRTC
  certificate.js          # halaman sertifikat
  realtime.js, credits.js, upload.js, auth.js, db.js
public/                   # website (client/, admin/, personel/, js/, css/)
mobile/                   # aplikasi React Native (Expo)
```

API personel (dipakai web & mobile, header `Authorization: Bearer <token>`) ada di `src/routes/portal.js`: `/api/portal/duty`, `/location`, `/tracking`, `/panic`, `/reports`, `/attendance/check-in|check-out`, `/checkpoints/scan`, `/events/nearby`, `/events/:id/apply`, `/hires/:id/respond`, `/tasks`, `/certificates`, serta `/api/chat/*`.
