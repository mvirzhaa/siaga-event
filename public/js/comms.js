/* SiagaEvent — chat & panggilan suara/video (WebRTC) untuk web client / personel */
(function () {
  if (window.Comms) return;
  const { $, $$, api, esc, fmt, toast } = SE;
  const socket = SE.getSocket();
  if (!socket) return;

  let iceServers = null;
  const getIce = async () => (iceServers = iceServers || (await api('/chat/ice')).iceServers);

  // ---------------- Nada dering (WebAudio, tanpa file) ----------------
  let ringTimer = null, audioCtx = null;
  function ring(on) {
    clearInterval(ringTimer);
    if (!on) return;
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const beep = () => {
      [0, 0.25].forEach((t) => {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.frequency.value = 880; o.connect(g); g.connect(audioCtx.destination);
        g.gain.setValueAtTime(0.15, audioCtx.currentTime + t);
        o.start(audioCtx.currentTime + t); o.stop(audioCtx.currentTime + t + 0.18);
      });
    };
    beep(); ringTimer = setInterval(beep, 1500);
  }

  // ---------------- Panggilan ----------------
  let call = null; // { id, hireId, media, pc, local, remote, role:'caller'|'callee', ui, startedAt, pending: [] }

  function ui(title, subtitle, photo) {
    const el = document.createElement('div');
    el.className = 'call-ui';
    el.innerHTML = `<style>
      .call-ui{position:fixed;inset:0;background:radial-gradient(circle at 50% 40%,rgba(0,229,255,.18),rgba(0,0,0,.96) 60%);z-index:6000;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff;font-family:var(--font)}
      .call-ui video.remote{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000}
      .call-ui video.local{position:absolute;right:20px;top:20px;width:220px;max-width:30vw;border-radius:8px;border:2px solid #fff;background:#111;z-index:2}
      .call-ui .who{z-index:2;text-align:center}
      .call-ui .av{width:120px;height:120px;border-radius:50%;background:#04101b center/cover;margin:0 auto 14px;display:grid;place-items:center;font-size:44px;font-weight:800;border:2px solid var(--neon);box-shadow:var(--glow-lg);animation:pulse 1.6s infinite;--c:#00e5ff}
      .call-ui .ctrl{position:absolute;bottom:40px;display:flex;gap:16px;z-index:3}
      .call-ui .ctrl button{width:62px;height:62px;border-radius:50%;border:1px solid var(--neon);font-size:24px;cursor:pointer;background:rgba(0,229,255,.1);color:#fff;box-shadow:var(--glow)}
      .call-ui .ctrl button.end{background:rgba(255,59,92,.3);border-color:var(--red);box-shadow:0 0 16px var(--red)}.call-ui .ctrl button.ok{background:rgba(34,245,160,.25);border-color:var(--green);box-shadow:0 0 16px var(--green)}.call-ui .ctrl button.off{background:#fff;color:#000}
    </style>
    <video class="remote hidden" autoplay playsinline></video><video class="local hidden" autoplay playsinline muted></video>
    <div class="who"><div class="av" style="${photo ? `background-image:url('${esc(photo)}')` : ''}">${photo ? '' : esc(SE.initials(title))}</div>
      <h2 style="margin:0">${esc(title)}</h2><div class="st" style="opacity:.8;margin-top:6px">${esc(subtitle)}</div></div>
    <div class="ctrl"></div>`;
    document.body.appendChild(el);
    return el;
  }

  function setControls(buttons) {
    const box = $('.ctrl', call.ui);
    box.innerHTML = '';
    buttons.forEach(([icon, cls, fn, title]) => {
      const b = document.createElement('button');
      b.textContent = icon; b.className = cls; b.title = title; b.onclick = fn;
      box.appendChild(b);
    });
  }
  const setStatus = (t) => { if (call) $('.st', call.ui).textContent = t; };

  async function getMedia(media) {
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: true, video: media === 'video' ? { width: 1280, height: 720 } : false });
    } catch (e) {
      throw new Error('Izin mikrofon/kamera ditolak atau perangkat tidak tersedia');
    }
  }

  async function createPC() {
    const pc = new RTCPeerConnection({ iceServers: await getIce() });
    pc.onicecandidate = (e) => { if (e.candidate) socket.emit('call:signal', { call_id: call.id, data: { type: 'candidate', candidate: e.candidate } }); };
    pc.ontrack = (e) => {
      const v = $('video.remote', call.ui);
      v.srcObject = e.streams[0];
      if (call.media === 'video') { v.classList.remove('hidden'); $('.who', call.ui).classList.add('hidden'); }
      else { v.classList.add('hidden'); v.play().catch(() => {}); }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') startTimer();
      if (['failed'].includes(pc.connectionState)) { toast('Koneksi panggilan gagal (cek jaringan / TURN server)', 'err'); hangup(); }
    };
    call.local.getTracks().forEach((t) => pc.addTrack(t, call.local));
    return pc;
  }

  function startTimer() {
    if (call.timer) return;
    call.startedAt = Date.now();
    call.timer = setInterval(() => {
      const s = Math.round((Date.now() - call.startedAt) / 1000);
      setStatus(`${call.media === 'video' ? 'Video' : 'Suara'} · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
    }, 1000);
  }

  function inCallControls() {
    const toggle = (kind, btn) => {
      const tr = call.local.getTracks().find((t) => t.kind === kind);
      if (!tr) return;
      tr.enabled = !tr.enabled;
      btn.classList.toggle('off', !tr.enabled);
    };
    const btns = [['🎙️', '', (e) => toggle('audio', e.currentTarget), 'Mute']];
    if (call.media === 'video') btns.push(['📷', '', (e) => toggle('video', e.currentTarget), 'Kamera']);
    btns.push(['✆', 'end', () => hangup(true), 'Tutup']);
    setControls(btns);
    if (call.media === 'video') { const lv = $('video.local', call.ui); lv.srcObject = call.local; lv.classList.remove('hidden'); }
  }

  function cleanup() {
    ring(false);
    if (!call) return;
    clearInterval(call.timer);
    if (call.pc) call.pc.close();
    if (call.local) call.local.getTracks().forEach((t) => t.stop());
    call.ui.remove();
    call = null;
  }
  function hangup(sendEnd) { if (call && sendEnd) socket.emit('call:end', { call_id: call.id }); cleanup(); }

  async function startCall(hireId, media, peer = {}) {
    if (call) return toast('Masih ada panggilan aktif', 'err');
    call = { hireId, media, role: 'caller', pending: [] };
    call.ui = ui(peer.name || 'Menghubungi...', media === 'video' ? 'Panggilan video · memanggil...' : 'Panggilan suara · memanggil...', peer.photo);
    setControls([['✆', 'end', () => hangup(true), 'Batalkan']]);
    try {
      call.local = await getMedia(media);
    } catch (e) { toast(e.message, 'err'); return cleanup(); }
    socket.emit('call:invite', { hire_id: hireId, media }, (r) => {
      if (!call) return;
      if (r.error) { toast(r.error, 'err'); return cleanup(); }
      call.id = r.call_id;
      if (r.offline) { toast('Lawan bicara sedang offline — tercatat sebagai panggilan tak terjawab', 'err'); return cleanup(); }
      ring(true);
    });
  }

  socket.on('call:accepted', async ({ call_id }) => {
    if (!call || call.id !== call_id) return;
    ring(false);
    setStatus('Menyambungkan...');
    call.pc = await createPC();
    const offer = await call.pc.createOffer();
    await call.pc.setLocalDescription(offer);
    socket.emit('call:signal', { call_id, data: { type: 'offer', sdp: offer } });
    inCallControls();
  });

  socket.on('call:incoming', (c) => {
    if (call) { socket.emit('call:reject', { call_id: c.call_id }); return; }
    call = { id: c.call_id, hireId: c.hire_id, media: c.media, role: 'callee', pending: [] };
    call.ui = ui(c.from.name, `${c.media === 'video' ? '📹 Panggilan video' : '📞 Panggilan suara'} masuk · ${c.event_name}`, c.from.photo);
    ring(true);
    setControls([
      ['✕', 'end', () => { socket.emit('call:reject', { call_id: c.call_id }); cleanup(); }, 'Tolak'],
      ['✆', 'ok', async () => {
        ring(false);
        try { call.local = await getMedia(c.media); } catch (e) { toast(e.message, 'err'); socket.emit('call:reject', { call_id: c.call_id }); return cleanup(); }
        call.pc = await createPC();
        socket.emit('call:accept', { call_id: c.call_id });
        setStatus('Menyambungkan...');
        inCallControls();
        for (const d of call.pending.splice(0)) await handleSignal(d);
      }, 'Angkat'],
    ]);
  });

  async function handleSignal(data) {
    const pc = call.pc;
    if (data.type === 'offer') {
      await pc.setRemoteDescription(data.sdp);
      const ans = await pc.createAnswer();
      await pc.setLocalDescription(ans);
      socket.emit('call:signal', { call_id: call.id, data: { type: 'answer', sdp: ans } });
    } else if (data.type === 'answer') {
      await pc.setRemoteDescription(data.sdp);
    } else if (data.type === 'candidate') {
      try { await pc.addIceCandidate(data.candidate); } catch { /* abaikan */ }
    }
  }

  socket.on('call:signal', async ({ call_id, data }) => {
    if (!call || call.id !== call_id) return;
    if (!call.pc) return call.pending.push(data);
    await handleSignal(data);
  });

  socket.on('call:ended', ({ call_id, status }) => {
    if (!call || call.id !== call_id) return;
    toast({ rejected: 'Panggilan ditolak', missed: 'Tidak dijawab', answered_elsewhere: 'Dijawab di perangkat lain' }[status] || 'Panggilan berakhir');
    cleanup();
  });

  // ---------------- Chat drawer ----------------
  let chat = null; // { hireId, el, lastId }

  function msgHtml(m, myRole) {
    const mine = m.sender_role === myRole;
    let content = esc(m.body || '');
    if (m.kind === 'image') content = `<a href="${esc(m.attachment)}" target="_blank"><img src="${esc(m.attachment)}" style="max-width:220px;border-radius:8px;display:block"></a>${content}`;
    if (m.kind === 'location' && m.meta) content = `📍 <a target="_blank" href="https://www.google.com/maps?q=${m.meta.lat},${m.meta.lng}">${content || 'Lokasi'} (${(+m.meta.lat).toFixed(5)}, ${(+m.meta.lng).toFixed(5)})</a>`;
    if (m.kind === 'call') return `<div style="text-align:center;margin:8px 0"><span class="chip">${content} · ${fmt.ago(m.created_at)}</span></div>`;
    return `<div style="display:flex;justify-content:${mine ? 'flex-end' : 'flex-start'};margin:6px 0">
      <div style="max-width:78%;padding:8px 12px;border-radius:8px;${mine ? 'background:rgba(0,229,255,.16);border:1px solid var(--neon);color:#fff;box-shadow:0 0 10px rgba(0,229,255,.25);border-bottom-right-radius:4px' : 'background:rgba(255,255,255,.04);border:1px solid var(--line-strong);border-bottom-left-radius:4px'}">
      ${content}<div style="font-size:.68rem;opacity:.6;text-align:right;margin-top:2px">${new Date(m.created_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}${mine && m.read_at ? ' ✓✓' : ''}</div></div></div>`;
  }

  async function openChat(hireId, { title, subtitle, photo } = {}) {
    closeChat();
    const myRole = SE.state.user.role === 'client' ? 'client' : 'personnel';
    const el = document.createElement('div');
    el.className = 'chat-drawer';
    el.innerHTML = `<style>
      .chat-drawer{position:fixed;right:0;top:0;bottom:0;width:400px;max-width:100vw;background:#030a12;border-left:1px solid var(--neon);z-index:4000;box-shadow:-6px 0 30px rgba(0,229,255,.25);display:flex;flex-direction:column;animation:pop .2s}
      .chat-drawer .hd{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid var(--line)}
      .chat-drawer .bd{flex:1;overflow-y:auto;padding:10px 14px;background:transparent}
      .chat-drawer .ft{display:flex;gap:6px;padding:10px;border-top:1px solid var(--line);align-items:center}
    </style>
    <div class="hd"><div class="av" style="width:40px;height:40px;border-radius:50%;background:#0a1828 center/cover;border:1px solid var(--neon);box-shadow:var(--glow);${photo ? `background-image:url('${esc(photo)}')` : ''}"></div>
      <div style="flex:1;min-width:0"><b>${esc(title || 'Chat')}</b><br><small class="muted">${esc(subtitle || '')}</small></div>
      <button class="icon-btn" data-call="audio" title="Telepon (internet)">📞</button>
      <button class="icon-btn" data-call="video" title="Video call">📹</button>
      <button class="icon-btn" data-close>✕</button></div>
    <div class="bd"><div class="empty">Memuat...</div></div>
    <form class="ft"><label class="icon-btn" title="Kirim foto" style="margin:0">🖼️<input type="file" accept="image/*" class="hidden"></label>
      <input name="body" placeholder="Tulis pesan..." autocomplete="off"><button class="btn sm">Kirim</button></form>`;
    document.body.appendChild(el);
    chat = { hireId, el, myRole };
    $('[data-close]', el).onclick = closeChat;
    $$('[data-call]', el).forEach((b) => b.onclick = () => startCall(hireId, b.dataset.call, { name: title, photo }));
    const bd = $('.bd', el);
    const r = await api(`/chat/${hireId}/messages`);
    bd.innerHTML = r.messages.map((m) => msgHtml(m, myRole)).join('') || '<div class="empty">Belum ada pesan. Sapa duluan 👋</div>';
    bd.scrollTop = bd.scrollHeight;
    api(`/chat/${hireId}/read`, { method: 'POST' }).catch(() => {});
    const form = $('form', el);
    form.onsubmit = async (e) => {
      e.preventDefault();
      const body = form.body.value.trim();
      if (!body) return;
      form.body.value = '';
      try { await api(`/chat/${hireId}/messages`, { body: { body } }); } catch (err) { toast(err.message, 'err'); }
    };
    $('input[type=file]', el).onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const fd = new FormData(); fd.append('image', f);
      try { await api(`/chat/${hireId}/messages`, { form: fd }); } catch (err) { toast(err.message, 'err'); }
      e.target.value = '';
    };
    setTimeout(() => form.body.focus(), 50);
  }
  function closeChat() { if (chat) { chat.el.remove(); chat = null; } }

  socket.on('chat:message', (m) => {
    if (chat && String(chat.hireId) === String(m.hire_id)) {
      const bd = $('.bd', chat.el);
      if (bd.querySelector('.empty')) bd.innerHTML = '';
      bd.insertAdjacentHTML('beforeend', msgHtml(m, chat.myRole));
      bd.scrollTop = bd.scrollHeight;
      if (m.sender_user_id !== SE.state.user.id) api(`/chat/${m.hire_id}/read`, { method: 'POST' }).catch(() => {});
    } else if (m.sender_user_id !== SE.state.user.id && m.kind !== 'call') {
      toast(`💬 ${m.sender_name || 'Pesan baru'}: ${(m.body || '[foto]').slice(0, 80)}`);
    }
    document.dispatchEvent(new CustomEvent('chat:message', { detail: m }));
  });

  window.Comms = { startCall, openChat, closeChat };
})();
