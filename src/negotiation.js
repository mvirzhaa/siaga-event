// Logika tawar-menawar tarif harian antara client & personel (dipakai web client & portal/mobile)
const { notify } = require('./realtime');
const { bad } = require('./util');

const MIN_RATE = 10000;
const MAX_RATE = 100000000;

/** Nama event lain yang bentrok jadwal (personel sudah accepted), atau null */
async function busyWith(db, personnelId, eventId, start, end) {
  const { rows } = await db.query(
    `SELECT e.name FROM hires hx JOIN events e ON e.id=hx.event_id
      WHERE hx.personnel_id=$1 AND hx.status='accepted' AND e.status='aktif' AND e.id<>$2
        AND e.start_at < $4 AND e.end_at > $3 LIMIT 1`, [personnelId, eventId, start, end]);
  return rows.length ? rows[0].name : null;
}

function checkRate(amount) {
  const n = parseInt(amount, 10);
  if (!Number.isFinite(n) || n < MIN_RATE || n > MAX_RATE) throw bad('Nominal tarif harian minimal Rp10.000');
  return n;
}

/**
 * role: 'client' | 'personnel'  — pihak yang melakukan aksi
 * action: 'accept' | 'counter' | 'reject'
 * Baris hire harus sudah dikunci (FOR UPDATE) oleh pemanggil.
 */
async function negotiate(db, hire, { role, action, amount, note, actorName }) {
  if (hire.status !== 'pending') throw bad('Penawaran ini sudah selesai / dibatalkan');
  if (hire.event_status !== 'aktif') throw bad('Event sudah tidak aktif');
  const other = role === 'client' ? 'personnel' : 'client';
  note = (note || '').slice(0, 500) || null;

  if (action === 'accept') {
    if (hire.turn !== role) throw bad('Menunggu jawaban pihak lain atas tawaran terakhir Anda');
    const busy = await busyWith(db, hire.personnel_id, hire.event_id, hire.start_at, hire.end_at);
    if (busy) throw bad(`Personel sudah bertugas di event "${busy}" pada waktu yang sama`);
    await db.query(`UPDATE hires SET status='accepted', agreed_rate=offered_rate, turn=NULL, responded_at=NOW(),
                    response_note=COALESCE($2, response_note) WHERE id=$1`, [hire.id, note]);
    await db.query(`INSERT INTO hire_offers (hire_id, by_role, action, amount, note) VALUES ($1,$2,'accept',$3,$4)`,
      [hire.id, role, hire.offered_rate, note]);
  } else if (action === 'counter') {
    if (hire.turn !== role) throw bad('Tunggu jawaban pihak lain sebelum menawar lagi');
    const n = checkRate(amount);
    await db.query(`UPDATE hires SET offered_rate=$2, turn=$3 WHERE id=$1`, [hire.id, n, other]);
    await db.query(`INSERT INTO hire_offers (hire_id, by_role, action, amount, note) VALUES ($1,$2,'counter',$3,$4)`,
      [hire.id, role, n, note]);
  } else if (action === 'reject') {
    await db.query(`UPDATE hires SET status='rejected', turn=NULL, responded_at=NOW(), response_note=$2 WHERE id=$1`, [hire.id, note]);
    await db.query(`INSERT INTO hire_offers (hire_id, by_role, action, note) VALUES ($1,$2,'reject',$3)`, [hire.id, role, note]);
  } else {
    throw bad('Aksi tidak dikenal');
  }

  const rp = (n) => 'Rp' + Number(n).toLocaleString('id-ID');
  const msg = {
    accept: `${actorName} MENYETUJUI tarif ${rp(hire.offered_rate)}/hari untuk event "${hire.event_name}".`,
    counter: `${actorName} menawar ${rp(amount)}/hari untuk event "${hire.event_name}".`,
    reject: `${actorName} menolak penawaran untuk event "${hire.event_name}".`,
  }[action];
  const title = { accept: 'Kesepakatan tercapai ✔', counter: 'Tawaran balik', reject: 'Penawaran ditolak' }[action];
  if (role === 'client') {
    await notify(hire.personnel_user_id, title, msg, `/personel/?hire=${hire.id}`, db);
  } else {
    await notify(hire.client_id, title, msg, `/client/event.html?id=${hire.event_id}&tab=personel`, db);
  }
  return action === 'accept' ? 'accepted' : action === 'reject' ? 'rejected' : 'pending';
}

/** SELECT hire + data yang diperlukan negosiasi, dengan kunci baris */
const LOCK_HIRE_SQL = `
  SELECT h.*, e.name AS event_name, e.start_at, e.end_at, e.status AS event_status,
         p.user_id AS personnel_user_id, p.full_name
    FROM hires h JOIN events e ON e.id=h.event_id JOIN personnel p ON p.id=h.personnel_id
   WHERE h.id=$1 FOR UPDATE OF h`;

module.exports = { negotiate, busyWith, checkRate, LOCK_HIRE_SQL };
