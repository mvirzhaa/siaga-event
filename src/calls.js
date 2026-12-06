// Signaling panggilan suara/video (WebRTC) lewat Socket.IO.
// Media mengalir peer-to-peer (atau lewat TURN); server hanya meneruskan offer/answer/ICE.
const crypto = require('crypto');
const { query } = require('./db');

const RING_TIMEOUT_MS = 40000;
const calls = new Map(); // call_id -> { caller, callee, hire_id, media, timer, startedAt }

/** Pihak-pihak pada satu hiring: client pemilik event & user personel */
async function hireParties(hireId) {
  const { rows } = await query(
    `SELECT h.id, h.status, h.event_id, e.name AS event_name, e.client_id, p.user_id AS personnel_user_id,
            p.full_name AS personnel_name, p.photo AS personnel_photo, u.name AS client_name, u.organization AS client_org
       FROM hires h JOIN events e ON e.id=h.event_id JOIN personnel p ON p.id=h.personnel_id JOIN users u ON u.id=e.client_id
      WHERE h.id=$1`, [hireId]);
  return rows[0] || null;
}

function attach(io, socket, { notify, emitToUser, saveCallMessage }) {
  const me = socket.user.id;
  const other = (c) => (c.caller === me ? c.callee : c.caller);
  const isParty = (c) => c && (c.caller === me || c.callee === me);

  async function finish(callId, status, notifyEvent) {
    const c = calls.get(callId);
    if (!c) return;
    clearTimeout(c.timer);
    calls.delete(callId);
    const final = status || (c.startedAt ? 'ended' : 'missed');
    await query(`UPDATE call_logs SET status=$1, ended_at=NOW() WHERE call_uuid=$2`, [final, callId]);
    const duration = c.startedAt ? Math.round((Date.now() - c.startedAt) / 1000) : 0;
    await saveCallMessage(c, final, duration).catch(() => {});
    if (notifyEvent) {
      emitToUser(c.caller, notifyEvent, { call_id: callId, status: final });
      emitToUser(c.callee, notifyEvent, { call_id: callId, status: final });
    }
    if (final === 'missed') {
      await notify(c.callee, '📞 Panggilan tak terjawab', `Panggilan ${c.media === 'video' ? 'video' : 'suara'} dari ${c.callerName}`, null).catch(() => {});
    }
  }

  socket.on('call:invite', async ({ hire_id, media }, ack = () => {}) => {
    try {
      const h = await hireParties(Number(hire_id));
      if (!h || ![h.client_id, h.personnel_user_id].includes(me)) return ack({ error: 'Tidak berhak melakukan panggilan' });
      if (!['accepted', 'pending'].includes(h.status)) return ack({ error: 'Panggilan hanya untuk hiring yang aktif' });
      const callee = me === h.client_id ? h.personnel_user_id : h.client_id;
      const online = (await io.in(`user:${callee}`).fetchSockets()).length > 0;
      const callId = crypto.randomUUID();
      const mediaType = media === 'video' ? 'video' : 'audio';
      const callerName = me === h.client_id ? (h.client_org || h.client_name) : h.personnel_name;
      await query(`INSERT INTO call_logs (call_uuid, hire_id, caller_user_id, callee_user_id, media) VALUES ($1,$2,$3,$4,$5)`,
        [callId, h.id, me, callee, mediaType]);
      const c = { caller: me, callee, hire_id: h.id, media: mediaType, callerName, startedAt: null };
      calls.set(callId, c);
      if (!online) {
        ack({ call_id: callId, offline: true });
        return finish(callId, 'missed', 'call:ended');
      }
      c.timer = setTimeout(() => finish(callId, 'missed', 'call:ended'), RING_TIMEOUT_MS);
      emitToUser(callee, 'call:incoming', {
        call_id: callId, hire_id: h.id, media: mediaType, event_name: h.event_name,
        from: { id: me, name: callerName, photo: me === h.client_id ? null : h.personnel_photo },
      });
      ack({ call_id: callId });
    } catch (e) {
      ack({ error: e.message });
    }
  });

  socket.on('call:accept', async ({ call_id }) => {
    const c = calls.get(call_id);
    if (!c || c.callee !== me) return;
    clearTimeout(c.timer);
    c.startedAt = Date.now();
    await query(`UPDATE call_logs SET status='ongoing', started_at=NOW() WHERE call_uuid=$1`, [call_id]);
    emitToUser(c.caller, 'call:accepted', { call_id });
    // beri tahu perangkat lain milik callee agar berhenti berdering
    socket.to(`user:${me}`).emit('call:ended', { call_id, status: 'answered_elsewhere' });
  });

  socket.on('call:reject', async ({ call_id }) => {
    const c = calls.get(call_id);
    if (!c || c.callee !== me) return;
    await finish(call_id, 'rejected', 'call:ended');
  });

  socket.on('call:end', async ({ call_id }) => {
    const c = calls.get(call_id);
    if (!isParty(c)) return;
    await finish(call_id, null, 'call:ended');
  });

  // offer / answer / ice-candidate diteruskan apa adanya ke lawan bicara
  socket.on('call:signal', ({ call_id, data }) => {
    const c = calls.get(call_id);
    if (!isParty(c)) return;
    emitToUser(other(c), 'call:signal', { call_id, data });
  });

  socket.on('disconnect', async () => {
    const still = (await io.in(`user:${me}`).fetchSockets()).length > 0;
    if (still) return;
    for (const [id, c] of calls) if (isParty(c)) await finish(id, null, 'call:ended');
  });
}

module.exports = { attach, hireParties };
