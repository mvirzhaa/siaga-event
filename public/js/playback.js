/* SiagaEvent — Putar ulang rute live tracking personel (seperti memutar video) */
(function () {
  const { $, $$, api, esc, fmt, toast, qs } = SE;
  const eventId = qs('id');
  const PALETTE = ['#00e5ff', '#ffb020', '#ff4fd8', '#22f5a0', '#ff7a1a', '#a78bfa', '#ff3b5c', '#3b9dff', '#eaff00', '#2dd4bf', '#f472b6', '#84cc16'];
  const EV_STYLE = {
    scan: { icon: '▦', color: '#00e5ff', name: 'Scan QR' },
    report: { icon: '📝', color: '#ffb020', name: 'Laporan' },
    panic: { icon: '🚨', color: '#ff3b5c', name: 'Panic' },
    dispatch: { icon: '🧭', color: '#ff7a1a', name: 'Perintah' },
    checkin: { icon: '⏱', color: '#22f5a0', name: 'Presensi masuk' },
    checkout: { icon: '⏱', color: '#a78bfa', name: 'Presensi keluar' },
  };
  const GAP_MS = 2 * 60 * 1000;    // > 2 menit tanpa titik = sinyal/aktivitas berhenti

  let ready = false, map, data = null, people = [], t = 0, playing = false, last = 0, live = false, follow = null;
  let ctx, evLayer;

  // ---------------------------------------------------------------- util
  const hav = (a, b) => {
    const R = 6371000, r = Math.PI / 180;
    const dLat = (b[1] - a[1]) * r, dLng = (b[2] - a[2]) * r;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  };
  const clock = (ms) => new Date(ms).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const dateS = (ms) => new Date(ms).toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const dur = (s) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h} j ${m} m` : `${m} m ${s % 60} d`; };
  /** indeks titik terakhir dengan waktu <= ms (binary search) */
  function idxAt(pts, ms) {
    let lo = 0, hi = pts.length - 1, ans = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (pts[mid][0] <= ms) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
    return ans;
  }

  // ---------------------------------------------------------------- init
  async function init() {
    if (ready) { setTimeout(() => map.invalidateSize(), 60); return; }
    ready = true;
    map = MK.baseMap('rpMap', { center: [-6.595, 106.8], zoom: 17 });
    ctx = L.featureGroup().addTo(map);           // pin/zona/rute event sebagai konteks
    evLayer = L.featureGroup().addTo(map);       // penanda kejadian
    const feats = await api(`/events/${eventId}/features`);
    feats.forEach((f) => {
      const l = MK.drawFeature(f, ctx);
      if (l.setStyle && f.kind === 'zone') l.setStyle({ fillOpacity: 0.08 });
      l.bindTooltip(f.name);
    });
    ctx.setZIndex && ctx.setZIndex(1);
    bindControls();
    await load();
  }

  async function load(params = {}) {
    const q = new URLSearchParams();
    if (params.from) q.set('from', params.from.toISOString());
    if (params.to) q.set('to', params.to.toISOString());
    $('#rpInfo').textContent = 'Memuat data...';
    const prevSel = new Map(people.map((p) => [p.personnel_id, p.on]));
    clearPeople();
    data = await api(`/events/${eventId}/playback?${q}`);
    $('#rpFrom').value = fmt.local(data.range.from);
    $('#rpTo').value = fmt.local(data.range.to);
    let ci = 0;
    people = data.personnel.map((p) => {
      const pts = p.points;
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + (pts[i][0] - pts[i - 1][0] < GAP_MS * 5 ? hav(pts[i - 1], pts[i]) : 0));
      return { ...p, color: PALETTE[ci++ % PALETTE.length], cum, on: prevSel.has(p.personnel_id) ? prevSel.get(p.personnel_id) : pts.length > 0 };
    });
    const total = people.reduce((s, p) => s + p.points.length, 0);
    $('#rpInfo').textContent = `${fmt.num(total)} titik GPS · ${people.filter((p) => p.points.length).length} personel memiliki jejak` +
      (data.downsampled ? ' · data diringkas' : '');
    buildPeople();
    buildTicks();
    buildEventList();
    const firstT = Math.min(...people.filter((p) => p.points.length).map((p) => p.points[0][0]), data.range.to);
    t = Number.isFinite(firstT) ? Math.max(data.range.from, firstT - 5000) : data.range.from;
    render(true);
    fitAll();
    if (!total) toast('Belum ada data live tracking pada rentang ini. Personel perlu menyalakan Live Tracking di aplikasi mobile.', 'err');
  }

  function clearPeople() {
    people.forEach((p) => ['ghost', 'trail', 'head'].forEach((k) => p[k] && map.removeLayer(p[k])));
    evLayer && evLayer.clearLayers();
  }

  // ---------------------------------------------------------------- panel personel
  function buildPeople() {
    people.forEach((p) => {
      const ll = p.points.map((x) => [x[1], x[2]]);
      p.ghost = L.polyline(ll, { color: p.color, weight: 2, opacity: 0.22, dashArray: '2 6', lineCap: 'round', lineJoin: 'round', interactive: false });
      p.trail = L.polyline([], { color: p.color, weight: 4, opacity: 0.95, lineCap: 'round', lineJoin: 'round', smoothFactor: 1 });
      p.head = L.marker([data.event.lat, data.event.lng], {
        icon: L.divIcon({ className: '', iconSize: [34, 34], iconAnchor: [17, 17],
          html: `<div class="rp-head" style="--c:${p.color};background-image:url('${esc(p.photo)}')"></div>` }),
        zIndexOffset: 2000,
      }).bindTooltip(esc(p.full_name.split(' ')[0]), { permanent: true, direction: 'right', offset: [16, 0], className: 'rp-label' });
      p.head.on('click', () => setFollow(p.personnel_id));
      p.trailIdx = -2;
      applyVisibility(p);
    });
    $('#rpPeople').innerHTML = people.map((p) => `
      <div class="rp-person ${p.on ? '' : 'off'}" style="--c:${p.color}" data-p="${p.personnel_id}">
        <input type="checkbox" ${p.on ? 'checked' : ''} ${p.points.length ? '' : 'disabled'}>
        <img src="${esc(p.photo)}">
        <div class="grow"><b style="font-size:.86rem">${esc(p.full_name)}</b><br>
          <span class="st">${esc(p.category_icon)} ${p.points.length ? `<span data-st>—</span>` : 'tidak ada data tracking'}</span></div>
        ${p.points.length ? '<button class="btn xs ghost follow" title="Kamera mengikuti personel ini">◎</button>' : ''}
      </div>`).join('') || '<small class="muted">Belum ada personel bertugas.</small>';
    $$('#rpPeople .rp-person').forEach((el) => {
      const p = people.find((x) => x.personnel_id === +el.dataset.p);
      $('input', el).onchange = (e) => { p.on = e.target.checked; el.classList.toggle('off', !p.on); applyVisibility(p); render(true); };
      const fb = $('.follow', el);
      if (fb) fb.onclick = () => setFollow(follow === p.personnel_id ? null : p.personnel_id);
    });
  }

  function applyVisibility(p) {
    const on = p.on && p.points.length;
    [['ghost', $('#rpGhost').checked], ['trail', true], ['head', true]].forEach(([k, extra]) => {
      if (on && extra) { if (!map.hasLayer(p[k])) p[k].addTo(map); } else if (map.hasLayer(p[k])) map.removeLayer(p[k]);
    });
  }

  function setFollow(id) {
    follow = id;
    $$('#rpPeople .rp-person').forEach((el) => { const b = $('.follow', el); if (b) b.classList.toggle('on', +el.dataset.p === id); });
    if (id) { const p = people.find((x) => x.personnel_id === id); if (p.head) map.setView(p.head.getLatLng(), Math.max(map.getZoom(), 19)); }
  }

  // ---------------------------------------------------------------- timeline
  const span = () => Math.max(1, data.range.to - data.range.from);
  const pct = (ms) => ((ms - data.range.from) / span()) * 100;

  function buildTicks() {
    let html = '';
    // blok aktivitas (ada pergerakan) per personel terpilih
    people.filter((p) => p.on && p.points.length).forEach((p) => {
      let s = p.points[0][0], prev = s;
      const flush = (a, b) => { html += `<div class="act" style="left:${pct(a)}%;width:${Math.max(0.3, pct(b) - pct(a))}%"></div>`; };
      for (let i = 1; i < p.points.length; i++) {
        if (p.points[i][0] - prev > GAP_MS) { flush(s, prev); s = p.points[i][0]; }
        prev = p.points[i][0];
      }
      flush(s, prev);
    });
    data.events.forEach((e) => { html += `<div class="tick" style="left:${pct(e.t)}%;color:${EV_STYLE[e.type].color}" title="${esc(e.label)}"></div>`; });
    $('#rpTicks').innerHTML = html;
  }

  function buildEventList() {
    $('#rpEvCount').textContent = data.events.length;
    const name = (id) => (people.find((p) => p.personnel_id === id) || {}).full_name || '-';
    $('#rpEventList').innerHTML = data.events.map((e, i) => `<div class="feat" data-ei="${i}">
      <span>${EV_STYLE[e.type].icon}</span><span class="nm">${esc(e.label)}<br><small class="muted">${clock(e.t)} · ${esc(name(e.personnel_id))}</small></span></div>`).join('')
      || '<small class="muted">Tidak ada kejadian pada rentang ini.</small>';
    $$('#rpEventList [data-ei]').forEach((el) => el.onclick = () => {
      const e = data.events[+el.dataset.ei];
      seek(e.t - 15000); setPlaying(true);
      if (e.lat) map.setView([e.lat, e.lng], Math.max(map.getZoom(), 19));
    });
    data.events.forEach((e) => {
      e.marker = e.lat ? L.marker([e.lat, e.lng], { icon: L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13],
        html: `<div class="rp-ev" style="--c:${EV_STYLE[e.type].color}">${EV_STYLE[e.type].icon}</div>` }), zIndexOffset: 1500 })
        .bindPopup(`<b>${EV_STYLE[e.type].icon} ${esc(e.label)}</b><div style="font-size:12px">${esc(name(e.personnel_id))} · ${clock(e.t)}</div>`) : null;
    });
  }

  // ---------------------------------------------------------------- render frame
  function render(force) {
    if (!data) return;
    const trailMode = $('#rpTrail').value;
    let anyMoving = false;
    for (const p of people) {
      if (!p.on || !p.points.length) continue;
      const pts = p.points;
      const i = idxAt(pts, t);
      const st = $(`#rpPeople [data-p="${p.personnel_id}"] [data-st]`);
      if (i < 0) {                                          // belum mulai
        if (map.hasLayer(p.head)) map.removeLayer(p.head);
        p.trail.setLatLngs([]); p.trailIdx = -1;
        if (st) st.innerHTML = `mulai ${clock(pts[0][0])}`;
        continue;
      }
      if (!map.hasLayer(p.head)) p.head.addTo(map);
      let pos = [pts[i][1], pts[i][2]], dist = p.cum[i], stale = false, moving = false, speed = 0;
      const nx = pts[i + 1];
      if (nx && nx[0] - pts[i][0] <= GAP_MS) {                 // interpolasi di antara dua titik
        const f = (t - pts[i][0]) / (nx[0] - pts[i][0] || 1);
        pos = [pts[i][1] + (nx[1] - pts[i][1]) * f, pts[i][2] + (nx[2] - pts[i][2]) * f];
        const seg = hav(pts[i], nx);
        dist += seg * f;
        speed = nx[3] != null ? nx[3] : seg / ((nx[0] - pts[i][0]) / 1000);
        moving = true;
      } else if (t - pts[i][0] > GAP_MS) stale = true;        // diam / sinyal terakhir lama
      p.head.setLatLng(pos);
      const el = p.head.getElement() && p.head.getElement().firstChild;
      if (el) { el.classList.toggle('stale', stale); el.classList.toggle('moving', moving); }
      if (moving) anyMoving = true;

      // jejak
      if (trailMode === '0') p.trail.setLatLngs([]);
      else if (trailMode === 'full') {
        const ll = p.trail.getLatLngs();
        if (force || i < p.trailIdx || p.trailIdx < 0) { p.trail.setLatLngs(pts.slice(0, i + 1).map((x) => [x[1], x[2]]).concat([pos])); }
        else {
          ll.pop();
          for (let k = p.trailIdx + 1; k <= i; k++) ll.push(L.latLng(pts[k][1], pts[k][2]));
          ll.push(L.latLng(pos[0], pos[1]));
          p.trail.redraw();
        }
      } else {
        const from = t - Number(trailMode) * 60000;
        const j = Math.max(0, idxAt(pts, from));
        p.trail.setLatLngs(pts.slice(j, i + 1).filter((x) => x[0] >= from).map((x) => [x[1], x[2]]).concat([pos]));
      }
      p.trailIdx = i;
      if (st) {
        st.innerHTML = stale ? `<b>diam / tanpa sinyal</b> sejak ${clock(pts[i][0])} · ${fmt.dist(dist)}`
          : `<b>${fmt.dist(dist)}</b> ditempuh · ${moving ? (speed * 3.6).toFixed(1) + ' km/j' : 'berhenti'}`;
      }
      if (follow === p.personnel_id && (moving || force)) map.panTo(pos, { animate: false });
    }

    // kejadian di peta
    const showEv = $('#rpEvents').checked;
    data.events.forEach((e, k) => {
      if (!e.marker) return;
      const vis = showEv && e.t <= t && people.find((p) => p.personnel_id === e.personnel_id && p.on);
      if (vis && !evLayer.hasLayer(e.marker)) {
        e.marker.addTo(evLayer);
        if (playing && t - e.t < 60000) {
          const n = e.marker.getElement() && e.marker.getElement().firstChild;
          if (n) n.classList.add('new');
          if (e.type === 'panic') toast(`🚨 ${clock(e.t)} — ${e.label}`, 'err');
        }
      } else if (!vis && evLayer.hasLayer(e.marker)) evLayer.removeLayer(e.marker);
      const row = $(`#rpEventList [data-ei="${k}"]`);
      if (row) { row.classList.toggle('past', e.t < t - 60000); row.classList.toggle('now', Math.abs(e.t - t) <= 60000); }
    });

    // jam & slider
    $('#rpClock').innerHTML = `${clock(t)}<small>${dateS(t)}${live ? ' · LIVE' : ''}</small>`;
    $('#rpTime').textContent = `${clock(t)} / ${clock(data.range.to)}`;
    const p100 = Math.min(100, Math.max(0, pct(t)));
    $('#rpProgress').style.width = p100 + '%';
    if (document.activeElement !== $('#rpSlider')) $('#rpSlider').value = Math.round(p100 * 100);
    return anyMoving;
  }

  // ---------------------------------------------------------------- playback loop
  function nextPointAfter(ms) {
    let best = Infinity;
    for (const p of people) {
      if (!p.on || !p.points.length) continue;
      const i = idxAt(p.points, ms);
      if (p.points[i + 1]) best = Math.min(best, p.points[i + 1][0]);
    }
    return best;
  }

  function frame(now) {
    if (!playing) return;
    const dt = now - last; last = now;
    if (live) t = Date.now();
    else {
      t += dt * Number($('#rpSpeed').value);
      if ($('#rpSkip').checked) {                       // lompati jeda panjang tanpa pergerakan siapa pun
        const nxt = nextPointAfter(t);
        const anyActive = people.some((p) => p.on && p.points.length && (() => { const i = idxAt(p.points, t); return i >= 0 && p.points[i + 1] && p.points[i + 1][0] - p.points[i][0] <= GAP_MS; })());
        if (!anyActive && Number.isFinite(nxt) && nxt - t > 20000) t = nxt - 3000;
      }
      if (t >= data.range.to) { t = data.range.to; render(); setPlaying(false); return; }
    }
    render();
    requestAnimationFrame(frame);
  }

  function setPlaying(on) {
    if (on && !live && t >= data.range.to - 1000) t = data.range.from;
    playing = on;
    $('#rpPlay').textContent = on ? '❚❚' : '▶';
    if (on) { last = performance.now(); requestAnimationFrame(frame); }
  }

  function seek(ms) {
    if (live) setLive(false);
    t = Math.min(data.range.to, Math.max(data.range.from, ms));
    render(true);
  }

  function fitAll() {
    const b = L.latLngBounds([[data.event.lat, data.event.lng]]);
    people.forEach((p) => { if (p.on && p.points.length) b.extend(p.ghost.getBounds()); });
    if (ctx.getLayers().length) b.extend(ctx.getBounds());
    map.invalidateSize();
    map.fitBounds(b.pad(0.08), { maxZoom: 19 });
  }

  // ---------------------------------------------------------------- LIVE: tambahkan titik baru dari socket
  function setLive(on) {
    live = on;
    $('#rpLive').classList.toggle('amber', on);
    $('#rpLive').textContent = on ? '● LIVE AKTIF' : '● LIVE';
    if (on) {
      data.range.to = Math.max(data.range.to, Date.now());
      t = Date.now();
      setPlaying(true);
    }
  }
  function onLiveLocation(loc) {
    if (!data || String(loc.event_id || eventId) !== String(eventId)) return;
    const p = people.find((x) => x.personnel_id === loc.personnel_id);
    if (!p) return;
    const pt = [new Date(loc.at).getTime(), loc.lat, loc.lng, loc.speed, loc.accuracy];
    const prev = p.points[p.points.length - 1];
    p.cum.push((p.cum[p.cum.length - 1] || 0) + (prev ? hav(prev, pt) : 0));
    p.points.push(pt);
    p.ghost.addLatLng([pt[1], pt[2]]);
    if (!p.on && p.points.length === 1) { p.on = true; applyVisibility(p); buildPeopleChecks(); }
    data.range.to = Math.max(data.range.to, pt[0]);
    if (!playing) render(true);
  }

  // ---------------------------------------------------------------- kontrol
  function bindControls() {
    $('#rpPlay').onclick = () => setPlaying(!playing);
    $('#rpBack').onclick = () => seek(t - 60000);
    $('#rpFwd').onclick = () => seek(t + 60000);
    $('#rpSlider').oninput = (e) => seek(data.range.from + (e.target.value / 10000) * span());
    $('#rpFit').onclick = fitAll;
    $('#rpLive').onclick = () => setLive(!live);
    $('#rpTrail').onchange = () => { people.forEach((p) => { p.trailIdx = -2; }); render(true); };
    $('#rpGhost').onchange = () => people.forEach(applyVisibility);
    $('#rpEvents').onchange = () => render(true);
    $('#rpAll').onclick = () => { people.forEach((p) => { p.on = p.points.length > 0; applyVisibility(p); }); buildPeopleChecks(); render(true); buildTicks(); };
    $('#rpNone').onclick = () => { people.forEach((p) => { p.on = false; applyVisibility(p); }); buildPeopleChecks(); render(true); buildTicks(); };
    $('#rpLoad').onclick = () => {
      const from = new Date($('#rpFrom').value), to = new Date($('#rpTo').value);
      if (!(to > from)) return toast('Rentang waktu tidak valid', 'err');
      setPlaying(false); setLive(false);
      load({ from, to }).catch((e) => toast(e.message, 'err'));
    };
    $$('[data-quick]').forEach((b) => b.onclick = () => {
      setPlaying(false); setLive(false);
      if (b.dataset.quick === 'event') return load().catch((e) => toast(e.message, 'err'));
      const to = new Date(Math.min(Date.now(), data.range.to));
      load({ from: new Date(to - b.dataset.quick * 60000), to }).catch((e) => toast(e.message, 'err'));
    });
    $('#rpCsv').onclick = exportCsv;
    document.addEventListener('keydown', (e) => {
      if ($('[data-pane="replay"]').classList.contains('hidden') || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if (e.code === 'Space') { e.preventDefault(); setPlaying(!playing); }
      if (e.code === 'ArrowLeft') seek(t - 60000);
      if (e.code === 'ArrowRight') seek(t + 60000);
    });
    const s = SE.getSocket();
    if (s) s.on('personnel:location', onLiveLocation);
  }

  function buildPeopleChecks() {
    $$('#rpPeople .rp-person').forEach((el) => {
      const p = people.find((x) => x.personnel_id === +el.dataset.p);
      $('input', el).checked = p.on; el.classList.toggle('off', !p.on);
    });
  }

  function exportCsv() {
    if (!data) return;
    const rows = [['personel_id', 'nama', 'waktu', 'lat', 'lng', 'kecepatan_m_s', 'akurasi_m']];
    people.filter((p) => p.on).forEach((p) => p.points.forEach((x) =>
      rows.push([p.personnel_id, p.full_name, new Date(x[0]).toISOString(), x[1], x[2], x[3] ?? '', x[4] ?? ''])));
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `jejak-personel-event-${eventId}.csv`;
    a.click();
  }

  // buka saat tab "Putar Ulang Rute" dipilih
  function hook() {
    const btn = document.querySelector('#tabs [data-tab="replay"]');
    if (!btn) return setTimeout(hook, 200);
    btn.addEventListener('click', () => setTimeout(() => init().catch((e) => toast(e.message, 'err')), 30));
    if (qs('tab') === 'replay') setTimeout(() => init().catch((e) => toast(e.message, 'err')), 600);
  }
  hook();
})();
