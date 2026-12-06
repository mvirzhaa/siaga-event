/* SiagaEvent — utilitas front-end bersama */
(function () {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const BASE = (window.__BASE__ || '').replace(/\/+$/, '');
  const url = (p) => (typeof p === 'string' && p.startsWith('/') && !p.startsWith('//') && (!BASE || (p !== BASE && !p.startsWith(BASE + '/')))) ? BASE + p : p;

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  async function api(path, opts = {}) {
    const init = { method: opts.method || (opts.body || opts.form ? 'POST' : 'GET'), credentials: 'same-origin', headers: {} };
    if (opts.form) init.body = opts.form;
    else if (opts.body !== undefined) { init.body = JSON.stringify(opts.body); init.headers['Content-Type'] = 'application/json'; }
    const res = await fetch(url('/api' + path), init);
    let data = null;
    try { data = await res.json(); } catch { /* bukan JSON */ }
    if (res.status === 401 && !opts.noRedirect) { location.href = url('/?next=' + encodeURIComponent(location.pathname + location.search)); throw new Error('Sesi berakhir'); }
    if (!res.ok) { const e = new Error((data && data.error) || `Gagal (${res.status})`); e.data = data; e.status = res.status; throw e; }
    return data;
  }

  // ---------- Format ----------
  const DTF = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const DF = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  const fmt = {
    dt: (d) => (d ? DTF.format(new Date(d)) : '-'),
    date: (d) => (d ? DF.format(new Date(d)) : '-'),
    rp: (n) => 'Rp' + Number(n || 0).toLocaleString('id-ID'),
    num: (n) => Number(n || 0).toLocaleString('id-ID'),
    dist: (m) => (m >= 1000 ? (m / 1000).toFixed(2) + ' km' : Math.round(m || 0) + ' m'),
    dur: (s) => (s >= 3600 ? Math.floor(s / 3600) + ' j ' + Math.round((s % 3600) / 60) + ' mnt' : Math.max(1, Math.round((s || 0) / 60)) + ' mnt'),
    ago: (d) => {
      const s = (Date.now() - new Date(d)) / 1000;
      if (s < 60) return 'baru saja';
      if (s < 3600) return Math.floor(s / 60) + ' menit lalu';
      if (s < 86400) return Math.floor(s / 3600) + ' jam lalu';
      return Math.floor(s / 86400) + ' hari lalu';
    },
    // nilai untuk <input type="datetime-local">
    local: (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); },
  };

  function eventPhase(ev) {
    if (ev.status === 'dibatalkan') return { label: 'Dibatalkan', cls: 'red' };
    if (ev.status === 'selesai') return { label: 'Selesai', cls: '' };
    const now = Date.now(), s = new Date(ev.start_at), e = new Date(ev.end_at);
    if (now < s) return { label: 'Akan datang', cls: 'blue' };
    if (now <= e) return { label: 'Berlangsung', cls: 'green' };
    return { label: 'Lewat jadwal', cls: 'amber' };
  }

  // ---------- Toast & modal ----------
  function toast(msg, type = '') {
    let box = $('#toasts');
    if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
    const t = document.createElement('div');
    t.className = 'toast ' + type;
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(() => t.remove(), type === 'err' ? 6000 : 3500);
  }

  function modal({ title, body, size = '', foot = [], onClose }) {
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = `<div class="modal ${size}"><div class="modal-head"><h3>${esc(title)}</h3><button class="icon-btn" data-x>✕</button></div>
      <div class="modal-body"></div>${foot.length ? '<div class="modal-foot"></div>' : ''}</div>`;
    const bodyEl = $('.modal-body', bg);
    if (typeof body === 'string') bodyEl.innerHTML = body; else if (body) bodyEl.appendChild(body);
    const close = () => { bg.remove(); onClose && onClose(); };
    foot.forEach((b) => {
      const btn = document.createElement('button');
      btn.className = 'btn ' + (b.cls || '');
      btn.textContent = b.label;
      btn.onclick = async () => {
        if (!b.onClick) return close();
        btn.disabled = true;
        try { const r = await b.onClick({ close, el: bg }); if (r !== false) close(); }
        catch (e) { toast(e.message, 'err'); }
        finally { btn.disabled = false; }
      };
      $('.modal-foot', bg).appendChild(btn);
    });
    $('[data-x]', bg).onclick = close;
    bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(); });
    document.body.appendChild(bg);
    return { el: bg, body: bodyEl, close };
  }

  const confirmDialog = (message, { ok = 'Ya', cls = 'red', title = 'Konfirmasi' } = {}) => new Promise((resolve) => {
    let done = false;
    modal({ title, body: `<p>${message}</p>`, foot: [
      { label: 'Batal', cls: 'ghost' },
      { label: ok, cls, onClick: () => { done = true; resolve(true); } },
    ], onClose: () => { if (!done) resolve(false); } });
  });

  // ---------- Layout ----------
  const NAV = {
    client: [
      ['Menu', [['🗂️', 'Event Saya', '/client/'], ['➕', 'Buat Event', '/client/buat-event.html'], ['🪙', 'Kredit & Top Up', '/client/kredit.html']]],
      ['Akun', [['👤', 'Profil Akun', '/akun.html']]],
    ],
    admin: [
      ['Utama', [['📊', 'Dashboard', '/admin/'], ['📡', 'Monitoring Live', '/admin/monitor.html'], ['🪪', 'Data Personel', '/admin/personel.html'], ['➕', 'Tambah Personel', '/admin/personel-form.html']]],
      ['Transaksi', [['💳', 'Verifikasi Top Up', '/admin/topup.html'], ['🎟️', 'Voucher Event', '/admin/voucher.html'], ['🏢', 'Client', '/admin/client.html'], ['📅', 'Semua Event', '/admin/event.html']]],
      ['Sistem', [['⚙️', 'Pengaturan', '/admin/pengaturan.html'], ['👤', 'Profil Akun', '/akun.html']]],
    ],
    personnel: [
      ['Tugas', [['📨', 'Tawaran & Tugas', '/personel/'], ['🧭', 'Peta Tugas', '/personel/tugas.html']]],
      ['Akun', [['🪪', 'Profil Saya', '/personel/profil.html'], ['👤', 'Akun & Password', '/akun.html']]],
    ],
  };
  const HOME = { client: '/client/', admin: '/admin/', personnel: '/personel/' };

  let socket = null;
  const state = { user: null };

  async function initLayout({ roles, title = '', full = false }) {
    const user = await api('/auth/me');
    if (roles && !roles.includes(user.role)) { location.href = url(HOME[user.role]); throw new Error('redirect'); }
    state.user = user;
    const page = $('#page');
    const rawPath = location.pathname.replace(/index\.html$/, '');
    const path = BASE && rawPath.startsWith(BASE) ? (rawPath.slice(BASE.length) || '/') : rawPath;

    const shell = document.createElement('div');
    shell.className = 'app';
    shell.innerHTML = `
      <aside class="sidebar" id="sidebar">
        <div class="brand"><div class="brand-logo">🛡️</div><div>SiagaEvent<small>Event Security Platform</small></div></div>
        <nav class="nav">${NAV[user.role].map(([label, items]) => `<div class="nav-label">${label}</div>` + items.map(([ic, t, href]) =>
          `<a href="${url(href)}" class="${path === href || path === href.replace('.html', '') ? 'active' : ''}"><span class="ic">${ic}</span>${t}</a>`).join('')).join('')}</nav>
        <div class="grow"></div>
        <div class="side-user"><div class="av">${esc(user.name[0] || '?')}</div>
          <div style="min-width:0"><b>${esc(user.name)}</b><small>${{ client: 'Client', admin: 'Administrator', personnel: 'Personel' }[user.role]}</small></div>
          <button class="icon-btn" id="logoutBtn" title="Keluar">⎋</button></div>
      </aside>
      <div class="main">
        <header class="topbar">
          <button class="btn ghost sm menu-toggle" id="menuBtn">☰</button>
          <div class="title">${esc(title)}</div><div class="spacer"></div>
          ${user.role === 'client' ? `<a class="credit-pill" href="${url('/client/kredit.html')}" id="creditPill">🪙 <span>${fmt.num(user.credit_balance)}</span> token</a>` : ''}
          <button class="bell" id="bellBtn" title="Notifikasi">🔔<span class="dot ${user.unread_notifications ? '' : 'hidden'}">${user.unread_notifications}</span></button>
        </header>
        <div class="content ${full ? 'full' : ''}"></div>
      </div>`;
    document.body.prepend(shell);
    $('.content', shell).appendChild(page);
    page.classList.remove('hidden');
    if (full) { shell.classList.add('full-h'); page.style.flex = '1'; page.style.minHeight = '0'; page.style.display = 'flex'; page.style.flexDirection = 'column'; page.style.minWidth = '0'; }

    $('#logoutBtn').onclick = async () => { await api('/auth/logout', { method: 'POST' }); location.href = url('/'); };
    $('#menuBtn').onclick = () => $('#sidebar').classList.toggle('open');
    $('#bellBtn').onclick = toggleNotif;

    connectSocket();
    // chat & panggilan internet untuk client dan personel
    if (['client', 'personnel'].includes(user.role) && !window.Comms) {
      await new Promise((ok) => { const sc = document.createElement('script'); sc.src = url('/js/comms.js'); sc.onload = ok; sc.onerror = ok; document.head.appendChild(sc); });
    }
    return user;
  }

  async function refreshCredit() {
    const me = await api('/auth/me');
    state.user = me;
    const pill = $('#creditPill span');
    if (pill) pill.textContent = fmt.num(me.credit_balance);
    return me.credit_balance;
  }

  async function toggleNotif() {
    const existing = $('.notif-panel');
    if (existing) return existing.remove();
    const list = await api('/notifications');
    const panel = document.createElement('div');
    panel.className = 'notif-panel';
    panel.innerHTML = `<div class="row between" style="padding:10px 14px;border-bottom:1px solid var(--line)"><b>Notifikasi</b>
      <button class="btn xs ghost" id="readAll">Tandai dibaca</button></div>` +
      (list.length ? list.map((n) => `<div class="item ${n.read_at ? '' : 'unread'}" data-id="${n.id}" data-link="${esc(n.link || '')}">
        <b>${esc(n.title)}</b><div>${esc(n.body || '')}</div><small>${fmt.ago(n.created_at)}</small></div>`).join('')
        : '<div class="empty">Belum ada notifikasi</div>');
    document.body.appendChild(panel);
    $('#readAll', panel).onclick = async () => { await api('/notifications/read-all', { method: 'POST' }); setBadge(0); panel.remove(); };
    $$('.item', panel).forEach((it) => it.onclick = async () => {
      await api(`/notifications/${it.dataset.id}/read`, { method: 'POST' });
      if (it.dataset.link) location.href = url(it.dataset.link); else panel.remove();
    });
    setTimeout(() => document.addEventListener('click', function h(e) {
      if (!panel.contains(e.target) && e.target.id !== 'bellBtn') { panel.remove(); document.removeEventListener('click', h); }
    }), 0);
  }

  function setBadge(n) {
    const dot = $('#bellBtn .dot');
    if (!dot) return;
    dot.textContent = n;
    dot.classList.toggle('hidden', !n);
  }

  function connectSocket() {
    if (!window.io) return null;
    socket = window.io({ path: BASE + '/socket.io', withCredentials: true });
    socket.on('notification', (n) => {
      toast('🔔 ' + n.title + (n.body ? ' — ' + n.body : ''));
      const dot = $('#bellBtn .dot');
      setBadge((parseInt(dot && dot.textContent, 10) || 0) + 1);
      if (state.user.role === 'client') refreshCredit().catch(() => {});
    });
    return socket;
  }

  const getSocket = () => socket;

  function initials(name) { return String(name || '?').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase(); }
  const qs = (k) => new URLSearchParams(location.search).get(k);

  if (BASE) {
    const fixAttrs = (root) => {
      if (!root || root.nodeType !== 1) return;
      for (const [sel, attr] of [['a[href^="/"]', 'href'], ['img[src^="/"]', 'src'], ['video[src^="/"]', 'src'], ['source[src^="/"]', 'src'], ['iframe[src^="/"]', 'src']]) {
        const list = root.matches && root.matches(sel) ? [root] : [];
        if (root.querySelectorAll) list.push(...root.querySelectorAll(sel));
        for (const el of list) {
          const v = el.getAttribute(attr);
          if (v && v.startsWith('/') && !v.startsWith('//') && v !== BASE && !v.startsWith(BASE + '/')) el.setAttribute(attr, BASE + v);
        }
      }
    };
    new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach(fixAttrs))).observe(document.documentElement, { childList: true, subtree: true });
  }

  window.SE = { $, $$, esc, api, url, fmt, toast, modal, confirmDialog, initLayout, refreshCredit, getSocket, eventPhase, initials, qs, state };
})();
