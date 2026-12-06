// Socket.IO + notifikasi. Room: user:<id>, event:<id>
const { Server } = require('socket.io');
const { verify } = require('./auth');
const { query } = require('./db');
const calls = require('./calls');

let io = null;

function init(httpServer, basePath = '') {
  const socketPath = (basePath ? basePath.replace(/\/+$/, '') : '') + '/socket.io';
  io = new Server(httpServer, { path: socketPath, cors: { origin: true, credentials: true } });

  io.use((socket, next) => {
    let token = socket.handshake.auth && socket.handshake.auth.token;
    if (!token && socket.handshake.headers.cookie) {
      const m = socket.handshake.headers.cookie.match(/(?:^|;\s*)token=([^;]+)/);
      if (m) token = decodeURIComponent(m[1]);
    }
    const payload = token && verify(token);
    if (!payload) return next(new Error('unauthorized'));
    socket.user = payload;
    next();
  });

  io.on('connection', (socket) => {
    socket.join(`user:${socket.user.id}`);
    if (socket.user.role === 'admin') socket.join('admins');

    // client / personel bergabung ke room event (dicek haknya)
    socket.on('join-event', async (eventId) => {
      const id = Number(eventId);
      if (!id) return;
      const { rows } = await query(
        `SELECT 1 FROM events e WHERE e.id=$1 AND (e.client_id=$2 OR $3='admin' OR EXISTS (
            SELECT 1 FROM hires h JOIN personnel p ON p.id=h.personnel_id
             WHERE h.event_id=e.id AND p.user_id=$2 AND h.status='accepted'))`,
        [id, socket.user.id, socket.user.role]);
      if (rows.length) socket.join(`event:${id}`);
    });
    socket.on('leave-event', (eventId) => socket.leave(`event:${Number(eventId)}`));

    // panggilan suara / video WebRTC
    calls.attach(io, socket, { notify, emitToUser, saveCallMessage });
  });
  return io;
}

const emitToUser = (userId, ev, data) => io && io.to(`user:${userId}`).emit(ev, data);
const emitToEvent = (eventId, ev, data) => io && io.to(`event:${eventId}`).emit(ev, data);
const emitToAdmins = (ev, data) => io && io.to('admins').emit(ev, data);

/** Catat ringkasan panggilan sebagai pesan chat */
async function saveCallMessage(c, status, duration) {
  const media = c.media === 'video' ? 'video' : 'suara';
  const mm = `${Math.floor(duration / 60)}:${String(duration % 60).padStart(2, '0')}`;
  const body = status === 'ended' ? `📞 Panggilan ${media} · ${mm}`
    : status === 'rejected' ? `📞 Panggilan ${media} ditolak` : `📞 Panggilan ${media} tak terjawab`;
  const h = await query(`SELECT e.client_id FROM hires h JOIN events e ON e.id=h.event_id WHERE h.id=$1`, [c.hire_id]);
  const role = h.rows[0] && h.rows[0].client_id === c.caller ? 'client' : 'personnel';
  const { rows } = await query(
    `INSERT INTO chat_messages (hire_id, sender_user_id, sender_role, body, kind, meta) VALUES ($1,$2,$3,$4,'call',$5) RETURNING *`,
    [c.hire_id, c.caller, role, body, { status, duration, media: c.media }]);
  emitToUser(c.caller, 'chat:message', rows[0]);
  emitToUser(c.callee, 'chat:message', rows[0]);
}

/** Simpan notifikasi ke DB lalu dorong realtime */
async function notify(userId, title, body, link, db = { query }) {
  const { rows } = await db.query(
    `INSERT INTO notifications (user_id, title, body, link) VALUES ($1,$2,$3,$4) RETURNING *`,
    [userId, title, body || null, link || null]);
  emitToUser(userId, 'notification', rows[0]);
  return rows[0];
}

module.exports = { init, emitToUser, emitToEvent, emitToAdmins, notify };
