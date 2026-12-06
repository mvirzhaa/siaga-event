-- =========================================================
-- SiagaEvent — skema database PostgreSQL
-- =========================================================

CREATE TABLE IF NOT EXISTS users (
  id              SERIAL PRIMARY KEY,
  name            VARCHAR(150) NOT NULL,
  email           VARCHAR(150) NOT NULL UNIQUE,
  password_hash   VARCHAR(200) NOT NULL,
  role            VARCHAR(20)  NOT NULL CHECK (role IN ('admin','client','personnel')),
  phone           VARCHAR(30),
  organization    VARCHAR(150),
  credit_balance  INTEGER NOT NULL DEFAULT 0 CHECK (credit_balance >= 0),
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS settings (
  key    VARCHAR(60) PRIMARY KEY,
  value  JSONB NOT NULL
);

-- Ukuran event + biaya token
CREATE TABLE IF NOT EXISTS event_sizes (
  code        VARCHAR(20) PRIMARY KEY,
  label       VARCHAR(50) NOT NULL,
  token_cost  INTEGER NOT NULL CHECK (token_cost >= 0),
  description VARCHAR(200),
  sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS event_types (
  id          SERIAL PRIMARY KEY,
  name        VARCHAR(80) NOT NULL UNIQUE,
  icon        VARCHAR(10) DEFAULT '📌',
  created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS events (
  id            SERIAL PRIMARY KEY,
  client_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name          VARCHAR(200) NOT NULL,
  description   TEXT,
  start_at      TIMESTAMPTZ NOT NULL,
  end_at        TIMESTAMPTZ NOT NULL,
  lat           DOUBLE PRECISION NOT NULL,
  lng           DOUBLE PRECISION NOT NULL,
  address       TEXT,
  type_id       INTEGER REFERENCES event_types(id) ON DELETE SET NULL,
  size_code     VARCHAR(20) NOT NULL REFERENCES event_sizes(code),
  token_cost    INTEGER NOT NULL DEFAULT 0,
  cover_photo   VARCHAR(255),
  status        VARCHAR(20) NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif','selesai','dibatalkan')),
  open_recruitment BOOLEAN NOT NULL DEFAULT TRUE,
  attendance_radius_m INTEGER NOT NULL DEFAULT 200 CHECK (attendance_radius_m BETWEEN 20 AND 5000),   -- tampil di "event terdekat" & personel boleh apply
  recruitment_note VARCHAR(255),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_at > start_at)
);
CREATE INDEX IF NOT EXISTS idx_events_client ON events(client_id);

CREATE TABLE IF NOT EXISTS event_documents (
  id             SERIAL PRIMARY KEY,
  event_id       INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  file_path      VARCHAR(255) NOT NULL,
  original_name  VARCHAR(255) NOT NULL,
  mime_type      VARCHAR(120),
  size_bytes     INTEGER,
  uploaded_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------- Kredit / token ----------
CREATE TABLE IF NOT EXISTS credit_transactions (
  id             SERIAL PRIMARY KEY,
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount         INTEGER NOT NULL,             -- + masuk, - keluar
  type           VARCHAR(20) NOT NULL CHECK (type IN ('topup','event','upgrade','refund','bonus','adjust')),
  ref_id         INTEGER,
  description    VARCHAR(255),
  balance_after  INTEGER NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_credit_tx_user ON credit_transactions(user_id);

CREATE TABLE IF NOT EXISTS topup_packages (
  id          SERIAL PRIMARY KEY,
  name        VARCHAR(80) NOT NULL,
  tokens      INTEGER NOT NULL CHECK (tokens > 0),
  bonus       INTEGER NOT NULL DEFAULT 0,
  price       INTEGER NOT NULL CHECK (price >= 0),   -- rupiah
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS topups (
  id            SERIAL PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  package_id    INTEGER REFERENCES topup_packages(id) ON DELETE SET NULL,
  tokens        INTEGER NOT NULL CHECK (tokens > 0),
  price         INTEGER NOT NULL,
  method        VARCHAR(30) NOT NULL,
  proof_path    VARCHAR(255),
  status        VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','rejected')),
  note          VARCHAR(255),
  admin_note    VARCHAR(255),
  processed_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  processed_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------- Peta operasi ----------
-- kind: pin | zone | route | cctv
-- geometry: GeoJSON geometry (Point / Polygon / LineString)
CREATE TABLE IF NOT EXISTS map_features (
  id          SERIAL PRIMARY KEY,
  event_id    INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  kind        VARCHAR(10) NOT NULL CHECK (kind IN ('pin','zone','route','cctv')),
  name        VARCHAR(150) NOT NULL,
  category    VARCHAR(40),
  color       VARCHAR(20) DEFAULT '#2563eb',
  description TEXT,
  geometry    JSONB NOT NULL,
  props       JSONB NOT NULL DEFAULT '{}'::jsonb,
  qr_token    VARCHAR(40) NOT NULL DEFAULT md5(random()::text || clock_timestamp()::text),  -- isi QR titik (pin)
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_features_event ON map_features(event_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_features_qr ON map_features(qr_token);

-- ---------- Personel ----------
CREATE TABLE IF NOT EXISTS personnel_categories (
  code   VARCHAR(30) PRIMARY KEY,
  name   VARCHAR(60) NOT NULL,
  color  VARCHAR(20) NOT NULL,
  icon   VARCHAR(10) NOT NULL
);

CREATE TABLE IF NOT EXISTS personnel (
  id                     SERIAL PRIMARY KEY,
  user_id                INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  category               VARCHAR(30) NOT NULL REFERENCES personnel_categories(code),
  full_name              VARCHAR(150) NOT NULL,
  nik                    VARCHAR(30),
  gender                 VARCHAR(10) CHECK (gender IN ('L','P')),
  birth_place            VARCHAR(80),
  birth_date             DATE,
  phone                  VARCHAR(30),
  address                TEXT,
  photo                  VARCHAR(255),
  -- pendidikan
  education_level        VARCHAR(20),
  education_institution  VARCHAR(150),
  education_major        VARCHAR(100),
  graduation_year        INTEGER,
  -- postur & kesehatan
  height_cm              INTEGER,
  weight_kg              INTEGER,
  blood_type             VARCHAR(5),
  health_status          VARCHAR(40),
  medical_notes          TEXT,
  last_health_check      DATE,
  -- kompetensi
  skills                 TEXT[] NOT NULL DEFAULT '{}',
  languages              JSONB NOT NULL DEFAULT '[]'::jsonb,   -- [{lang, level}]
  experience_years       INTEGER NOT NULL DEFAULT 0,
  scores                 JSONB NOT NULL DEFAULT '{}'::jsonb,   -- skor radar 0-100
  bio                    TEXT,
  daily_rate             INTEGER DEFAULT 0,
  status                 VARCHAR(20) NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif','nonaktif')),
  -- lokasi terakhir (diisi web/mobile personel)
  last_lat               DOUBLE PRECISION,
  last_lng               DOUBLE PRECISION,
  last_location_at       TIMESTAMPTZ,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_personnel_category ON personnel(category);

CREATE TABLE IF NOT EXISTS personnel_certificates (
  id            SERIAL PRIMARY KEY,
  personnel_id  INTEGER NOT NULL REFERENCES personnel(id) ON DELETE CASCADE,
  name          VARCHAR(200) NOT NULL,
  issuer        VARCHAR(150),
  year          INTEGER,
  file_path     VARCHAR(255)
);

CREATE TABLE IF NOT EXISTS personnel_experiences (
  id            SERIAL PRIMARY KEY,
  personnel_id  INTEGER NOT NULL REFERENCES personnel(id) ON DELETE CASCADE,
  title         VARCHAR(200) NOT NULL,
  organization  VARCHAR(150),
  year_start    INTEGER,
  year_end      INTEGER,
  description   TEXT
);

-- ---------- Hiring ----------
CREATE TABLE IF NOT EXISTS hires (
  id               SERIAL PRIMARY KEY,
  event_id         INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  personnel_id     INTEGER NOT NULL REFERENCES personnel(id) ON DELETE CASCADE,
  client_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status           VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected','cancelled')),
  message          TEXT,
  post_feature_id  INTEGER REFERENCES map_features(id) ON DELETE SET NULL,
  response_note    TEXT,
  responded_at     TIMESTAMPTZ,
  -- tawar-menawar tarif harian
  initiated_by     VARCHAR(10) NOT NULL DEFAULT 'client' CHECK (initiated_by IN ('client','personnel')),
  offered_rate     INTEGER,                 -- tawaran terakhir (Rp/hari)
  agreed_rate      INTEGER,                 -- tarif yang disepakati
  turn             VARCHAR(10) CHECK (turn IN ('client','personnel')),  -- siapa yang harus menjawab
  -- saat bertugas
  tracking_on      BOOLEAN NOT NULL DEFAULT FALSE,
  -- penilaian & sertifikat
  rating           SMALLINT CHECK (rating BETWEEN 1 AND 5),
  rating_comment   TEXT,
  rated_at         TIMESTAMPTZ,
  certificate_no   VARCHAR(40) UNIQUE,
  certificate_issued_at TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_hire_active
  ON hires(event_id, personnel_id) WHERE status IN ('pending','accepted');
CREATE INDEX IF NOT EXISTS idx_hires_personnel ON hires(personnel_id);

-- ---------- Dispatch (perintah menuju titik) ----------
CREATE TABLE IF NOT EXISTS dispatches (
  id                 SERIAL PRIMARY KEY,
  hire_id            INTEGER NOT NULL REFERENCES hires(id) ON DELETE CASCADE,
  event_id           INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  personnel_id       INTEGER NOT NULL REFERENCES personnel(id) ON DELETE CASCADE,
  target_feature_id  INTEGER REFERENCES map_features(id) ON DELETE SET NULL,
  target_label       VARCHAR(150),
  target_lat         DOUBLE PRECISION NOT NULL,
  target_lng         DOUBLE PRECISION NOT NULL,
  origin_lat         DOUBLE PRECISION NOT NULL,
  origin_lng         DOUBLE PRECISION NOT NULL,
  route_geometry     JSONB NOT NULL,      -- GeoJSON LineString
  route_mode         VARCHAR(20) NOT NULL DEFAULT 'jalan',
  distance_m         INTEGER,
  duration_s         INTEGER,
  color              VARCHAR(20) DEFAULT '#dc2626',
  instruction        TEXT,
  priority           VARCHAR(10) NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','tinggi','darurat')),
  status             VARCHAR(20) NOT NULL DEFAULT 'dikirim'
                       CHECK (status IN ('dikirim','diterima','menuju','tiba','dibatalkan')),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_dispatch_personnel ON dispatches(personnel_id);
CREATE INDEX IF NOT EXISTS idx_dispatch_event ON dispatches(event_id);

-- ---------- Notifikasi ----------
CREATE TABLE IF NOT EXISTS notifications (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       VARCHAR(200) NOT NULL,
  body        TEXT,
  link        VARCHAR(255),
  read_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, read_at);

-- ---------- Riwayat tawar-menawar ----------
CREATE TABLE IF NOT EXISTS hire_offers (
  id          SERIAL PRIMARY KEY,
  hire_id     INTEGER NOT NULL REFERENCES hires(id) ON DELETE CASCADE,
  by_role     VARCHAR(10) NOT NULL CHECK (by_role IN ('client','personnel')),
  action      VARCHAR(10) NOT NULL CHECK (action IN ('offer','counter','accept','reject')),
  amount      INTEGER,
  note        TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_offers_hire ON hire_offers(hire_id);

-- ---------- Tugas khusus pengamanan ----------
CREATE TABLE IF NOT EXISTS special_tasks (
  id             SERIAL PRIMARY KEY,
  event_id       INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  hire_id        INTEGER NOT NULL REFERENCES hires(id) ON DELETE CASCADE,
  title          VARCHAR(200) NOT NULL,
  task_type      VARCHAR(20) NOT NULL DEFAULT 'lainnya'
                   CHECK (task_type IN ('kawal_vip','jaga_objek','jaga_area','patroli','medis','lainnya')),
  subject_name   VARCHAR(150),            -- siapa / apa yang diamankan
  subject_photo  VARCHAR(255),
  description    TEXT,
  feature_id     INTEGER REFERENCES map_features(id) ON DELETE SET NULL,
  start_at       TIMESTAMPTZ,
  end_at         TIMESTAMPTZ,
  status         VARCHAR(20) NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif','dikonfirmasi','selesai','dibatalkan')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tasks_hire ON special_tasks(hire_id);

-- ---------- Laporan kejadian dari personel ----------
CREATE TABLE IF NOT EXISTS incident_reports (
  id            SERIAL PRIMARY KEY,
  event_id      INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  hire_id       INTEGER REFERENCES hires(id) ON DELETE SET NULL,
  personnel_id  INTEGER NOT NULL REFERENCES personnel(id) ON DELETE CASCADE,
  category      VARCHAR(40) NOT NULL,
  severity      VARCHAR(10) NOT NULL DEFAULT 'sedang' CHECK (severity IN ('rendah','sedang','tinggi')),
  description   TEXT NOT NULL,
  photos        TEXT[] NOT NULL DEFAULT '{}',
  lat           DOUBLE PRECISION,
  lng           DOUBLE PRECISION,
  status        VARCHAR(20) NOT NULL DEFAULT 'baru' CHECK (status IN ('baru','ditangani','selesai')),
  handler_note  TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_reports_event ON incident_reports(event_id);

-- ---------- Panic button ----------
CREATE TABLE IF NOT EXISTS panic_alerts (
  id            SERIAL PRIMARY KEY,
  event_id      INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  hire_id       INTEGER REFERENCES hires(id) ON DELETE SET NULL,
  personnel_id  INTEGER NOT NULL REFERENCES personnel(id) ON DELETE CASCADE,
  lat           DOUBLE PRECISION,
  lng           DOUBLE PRECISION,
  note          TEXT,
  status        VARCHAR(20) NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif','ditangani')),
  handled_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  handled_note  TEXT,
  handled_at    TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_panic_event ON panic_alerts(event_id, status);

-- ---------- Jejak live tracking ----------
CREATE TABLE IF NOT EXISTS location_logs (
  id            BIGSERIAL PRIMARY KEY,
  personnel_id  INTEGER NOT NULL REFERENCES personnel(id) ON DELETE CASCADE,
  event_id      INTEGER REFERENCES events(id) ON DELETE CASCADE,
  lat           DOUBLE PRECISION NOT NULL,
  lng           DOUBLE PRECISION NOT NULL,
  accuracy      REAL,
  speed         REAL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_loclog ON location_logs(event_id, personnel_id, created_at);

-- ---------- Presensi harian (masuk & keluar) ----------
CREATE TABLE IF NOT EXISTS attendances (
  id                  SERIAL PRIMARY KEY,
  hire_id             INTEGER NOT NULL REFERENCES hires(id) ON DELETE CASCADE,
  event_id            INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  personnel_id        INTEGER NOT NULL REFERENCES personnel(id) ON DELETE CASCADE,
  work_date           DATE NOT NULL,              -- tanggal (WIB)
  check_in_at         TIMESTAMPTZ,
  check_in_lat        DOUBLE PRECISION,
  check_in_lng        DOUBLE PRECISION,
  check_in_distance_m INTEGER,
  check_in_photo      VARCHAR(255),
  check_out_at        TIMESTAMPTZ,
  check_out_lat       DOUBLE PRECISION,
  check_out_lng       DOUBLE PRECISION,
  check_out_distance_m INTEGER,
  check_out_photo     VARCHAR(255),
  note                TEXT,
  UNIQUE (hire_id, work_date)
);
CREATE INDEX IF NOT EXISTS idx_attendance_event ON attendances(event_id, work_date);

-- ---------- Chat client <-> personel (per hiring) ----------
CREATE TABLE IF NOT EXISTS chat_messages (
  id              BIGSERIAL PRIMARY KEY,
  hire_id         INTEGER NOT NULL REFERENCES hires(id) ON DELETE CASCADE,
  sender_user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sender_role     VARCHAR(10) NOT NULL CHECK (sender_role IN ('client','personnel')),
  body            TEXT,
  attachment      VARCHAR(255),
  kind            VARCHAR(10) NOT NULL DEFAULT 'text' CHECK (kind IN ('text','image','location','call')),
  meta            JSONB,
  read_at         TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_chat_hire ON chat_messages(hire_id, id);

-- ---------- Log panggilan suara / video (WebRTC) ----------
CREATE TABLE IF NOT EXISTS call_logs (
  id              SERIAL PRIMARY KEY,
  call_uuid       VARCHAR(40) NOT NULL UNIQUE,
  hire_id         INTEGER NOT NULL REFERENCES hires(id) ON DELETE CASCADE,
  caller_user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  callee_user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  media           VARCHAR(10) NOT NULL CHECK (media IN ('audio','video')),
  status          VARCHAR(15) NOT NULL DEFAULT 'ringing' CHECK (status IN ('ringing','ongoing','ended','missed','rejected')),
  started_at      TIMESTAMPTZ,
  ended_at        TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------- Scan QR titik (checkpoint) oleh personel ----------
CREATE TABLE IF NOT EXISTS checkpoint_scans (
  id            BIGSERIAL PRIMARY KEY,
  feature_id    INTEGER NOT NULL REFERENCES map_features(id) ON DELETE CASCADE,
  event_id      INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  hire_id       INTEGER REFERENCES hires(id) ON DELETE SET NULL,
  personnel_id  INTEGER NOT NULL REFERENCES personnel(id) ON DELETE CASCADE,
  personnel_name VARCHAR(150) NOT NULL,        -- disimpan apa adanya saat scan
  scanned_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  lat           DOUBLE PRECISION,
  lng           DOUBLE PRECISION,
  distance_m    INTEGER,                       -- jarak HP ke titik saat scan (jika GPS tersedia)
  note          TEXT
);
CREATE INDEX IF NOT EXISTS idx_scans_event ON checkpoint_scans(event_id, scanned_at);
CREATE INDEX IF NOT EXISTS idx_scans_feature ON checkpoint_scans(feature_id, scanned_at);

-- ---------- Voucher event gratis (dibuat admin, dipakai client saat membuat event) ----------
CREATE TABLE IF NOT EXISTS vouchers (
  id          SERIAL PRIMARY KEY,
  code        VARCHAR(40) NOT NULL UNIQUE,         -- selalu huruf besar
  note        VARCHAR(200),                        -- mis. "Mitra BEM UIKA"
  size_code   VARCHAR(20) REFERENCES event_sizes(code) ON DELETE SET NULL,   -- NULL = berlaku untuk semua ukuran
  max_uses    INTEGER NOT NULL DEFAULT 1 CHECK (max_uses > 0),
  used_count  INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  valid_from  TIMESTAMPTZ,
  expires_at  TIMESTAMPTZ,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  batch       VARCHAR(40),                         -- penanda satu kali generate
  created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (used_count <= max_uses)
);
CREATE INDEX IF NOT EXISTS idx_vouchers_batch ON vouchers(batch);

CREATE TABLE IF NOT EXISTS voucher_redemptions (
  id          SERIAL PRIMARY KEY,
  voucher_id  INTEGER NOT NULL REFERENCES vouchers(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id    INTEGER REFERENCES events(id) ON DELETE SET NULL,
  tokens_saved INTEGER NOT NULL DEFAULT 0,
  redeemed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_redemptions_voucher ON voucher_redemptions(voucher_id);
CREATE INDEX IF NOT EXISTS idx_redemptions_user ON voucher_redemptions(user_id);

-- Migrasi idempoten (aman dijalankan ulang di database yang sudah ada: npm run db:init)
ALTER TABLE events ADD COLUMN IF NOT EXISTS voucher_id INTEGER REFERENCES vouchers(id) ON DELETE SET NULL;
ALTER TABLE credit_transactions DROP CONSTRAINT IF EXISTS credit_transactions_type_check;
ALTER TABLE credit_transactions ADD CONSTRAINT credit_transactions_type_check
  CHECK (type IN ('topup','event','upgrade','refund','bonus','adjust','voucher'));
