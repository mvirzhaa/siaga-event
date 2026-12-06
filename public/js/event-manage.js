/* Halaman kelola event (client): peta operasi, personel, dispatch, detail */
(async () => {
  const { $, $$, api, esc, fmt, toast, modal, confirmDialog, qs, eventPhase } = SE;
  const eventId = qs('id');
  if (!eventId) { location.href = SE.url('/client/'); return; }

  const user = await SE.initLayout({ roles: ['client', 'admin'], title: 'Kelola Event', full: true });
  const isOwner = user.role === 'client';
  const meta = await api('/meta');
  MK.setMeta(meta);
  let ev = await api('/events/' + eventId);

  let features = [], hires = [], dispatches = [], catalog = [];
  let catFilter = '';
  const layerById = new Map();
  const personMarkers = new Map();
  let pickCallback = null, drawContext = null, firstFit = true;

  // =====================================================================
  // Header & tab
  // =====================================================================
  function renderHeader() {
    const ph = eventPhase(ev);
    $('#evName').textContent = ev.name;
    $('#evPhase').innerHTML = `<span class="badge ${ph.cls}">${ph.label}</span>`;
    $('#evSize').textContent = `${ev.size_label} · ${ev.token_cost} token`;
    $('#evMeta').textContent = `${ev.type_icon || ''} ${ev.type_name || ''} · ${fmt.dt(ev.start_at)} – ${fmt.dt(ev.end_at)} · ${ev.address || ''}`;
  }
  renderHeader();

  function showTab(name) {
    $$('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    $$('[data-pane]').forEach((p) => p.classList.toggle('hidden', p.dataset.pane !== name));
    if (name === 'peta') setTimeout(() => map.invalidateSize(), 50);
    if (name === 'personel' && !catalog.length) loadCatalog();
    history.replaceState(null, '', `?id=${eventId}&tab=${name}`);
  }
  $$('#tabs button').forEach((b) => b.onclick = () => showTab(b.dataset.tab));
  $$('[data-pane]').forEach((p) => { if (p.dataset.pane !== 'peta') { p.style.flex = '1'; p.style.minHeight = '0'; } });

  if (!isOwner) $$('.tool, #dispatchBtn').forEach((b) => b.classList.add('hidden'));

  // =====================================================================
  // Peta
  // =====================================================================
  const map = MK.baseMap('map', { center: [ev.lat, ev.lng], zoom: 18 });
  const groups = {};
  ['zone', 'connectors', 'tracks', 'route', 'dispatch', 'pin', 'cctv', 'reports', 'team', 'alerts'].forEach((k) => { groups[k] = L.featureGroup().addTo(map); });
  L.circleMarker([ev.lat, ev.lng], { radius: 7, color: '#00e5ff', weight: 3, fillColor: '#001018', fillOpacity: 1 })
    .bindTooltip('Titik pusat event').addTo(map);

  const LAYER_LABELS = { pin: '📍 Pin', zone: '⬠ Zona', connectors: '🔗 Relasi', route: '〰️ Rute', cctv: '📹 CCTV', team: '👮 Personel',
    dispatch: '🧭 Perintah', reports: '📝 Laporan', alerts: '🚨 Darurat', tracks: '👣 Jejak 3 jam' };
  $('#layerToggles').innerHTML = Object.entries(LAYER_LABELS).map(([k, l]) =>
    `<label style="font-weight:500;display:flex;gap:4px;align-items:center;margin:0"><input type="checkbox" data-layer="${k}" checked>${l}</label>`).join('');
  $$('[data-layer]').forEach((c) => c.onchange = () => {
    if (c.checked) groups[c.dataset.layer].addTo(map); else map.removeLayer(groups[c.dataset.layer]);
  });

  // ---------- hint & mode pilih ----------
  function showHint(text, action) {
    $('#mapHintText').textContent = text;
    $('#mapHint').classList.remove('hidden');
    let a = $('#mapHintAction');
    if (a) a.remove();
    if (action) {
      a = document.createElement('button');
      a.id = 'mapHintAction'; a.className = 'btn xs amber'; a.textContent = action.label;
      a.onclick = action.onClick;
      $('#mapHint').insertBefore(a, $('#mapHintCancel'));
    }
  }
  function clearTool() {
    $('#mapHint').classList.add('hidden');
    $$('.tool').forEach((t) => t.classList.remove('active'));
    pickCallback = null; drawContext = null;
    map.pm.disableDraw();
    map.getContainer().style.cursor = '';
  }
  $('#mapHintCancel').onclick = () => { clearTool(); renderFeatures(); };

  function pickPoint(text, cb) {
    clearTool();
    showHint(text);
    map.getContainer().style.cursor = 'crosshair';
    pickCallback = cb;
  }
  map.on('click', (e) => {
    if (!pickCallback) return;
    const cb = pickCallback;
    clearTool();
    cb(e.latlng);
  });

  map.on('pm:create', ({ shape, layer }) => {
    const ctx = drawContext;
    const geom = layer.toGeoJSON().geometry;
    layer.remove();
    clearTool();
    if (!ctx) return;
    if (shape === 'Polygon' && ctx.kind === 'zone') openFeatureForm('zone', null, geom);
    if (shape === 'Line' && ctx.onLine) ctx.onLine(geom.coordinates);
  });

  function startDraw(shape, ctx, hint) {
    clearTool();
    drawContext = ctx;
    showHint(hint);
    map.pm.enableDraw(shape, { snappable: true, snapDistance: 15, finishOn: shape === 'Line' ? 'dblclick' : null,
      templineStyle: { color: '#f59e0b' }, hintlineStyle: { color: '#f59e0b', dashArray: [5, 5] },
      pathOptions: { color: '#f59e0b' } });
  }

  // ---------- alat ----------
  $$('.tool').forEach((btn) => btn.onclick = () => {
    const t = btn.dataset.tool;
    clearTool();
    btn.classList.add('active');
    if (t === 'pin') pickPoint('Klik pada peta untuk menempatkan pin / pos', (ll) => openFeatureForm('pin', null, pt(ll)));
    if (t === 'cctv') pickPoint('Klik pada peta untuk menempatkan kamera CCTV', (ll) => openFeatureForm('cctv', null, pt(ll)));
    if (t === 'zone') { btn.classList.add('active'); startDraw('Polygon', { kind: 'zone' }, 'Klik titik-titik sudut zona, klik titik pertama untuk menutup polygon'); }
    if (t === 'route') { btn.classList.remove('active'); openRouteForm(); }
  });
  const pt = (ll) => ({ type: 'Point', coordinates: [ll.lng, ll.lat] });

  // ---------- data fitur ----------
  async function loadFeatures() {
    features = await api(`/events/${eventId}/features`);
    renderFeatures();
  }
  const pins = () => features.filter((f) => f.kind === 'pin');
  const byId = (id) => features.find((f) => f.id === id);

  function pointInPolygon(lngLat, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if (((yi > lngLat[1]) !== (yj > lngLat[1])) && (lngLat[0] < ((xj - xi) * (lngLat[1] - yi)) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }

  function featureExtra(f) {
    let html = '';
    if (f.kind === 'pin') {
      const staff = hires.filter((h) => h.status === 'accepted' && h.post_feature_id === f.id);
      html += `<div style="margin-top:6px;font-size:12px">👮 Personel: ${staff.length ? staff.map((h) => esc(h.full_name)).join(', ') : '<i class="muted">belum ada</i>'}</div>`;
      if (f.props && f.props.capacity) html += `<div style="font-size:12px">Kapasitas: ${f.props.capacity} orang</div>`;
      const sc = scans.filter((x) => x.feature_id === f.id);
      html += `<div style="font-size:12px">▦ Scan QR: <b>${sc.length}</b>${sc[0] ? ` · terakhir ${esc(sc[0].personnel_name)} ${fmt.ago(sc[0].scanned_at)}` : ''}</div>`;
      const zones = features.filter((z) => z.kind === 'zone' && (z.props.linked_pin_ids || []).includes(f.id));
      if (zones.length) html += `<div style="font-size:12px">⬠ Zona: ${zones.map((z) => esc(z.name)).join(', ')}</div>`;
    }
    if (f.kind === 'zone') {
      const linked = (f.props.linked_pin_ids || []).map(byId).filter(Boolean);
      html += `<div style="margin-top:6px;font-size:12px">🔗 Titik terhubung: ${linked.length ? linked.map((p) => esc(p.name)).join(', ') : '<i>-</i>'}</div>`;
    }
    if (f.kind === 'route') {
      const fr = byId(f.props.from_id), to = byId(f.props.to_id);
      html += `<div style="margin-top:6px;font-size:12px">${esc(fr ? fr.name : 'Asal')} ➜ ${esc(to ? to.name : 'Tujuan')}</div>`;
      if (f.props.distance_m) html += `<div style="font-size:12px">Panjang: ${fmt.dist(f.props.distance_m)} · mode ${esc(f.props.mode)}</div>`;
    }
    const btns = [];
    if (f.kind === 'cctv') btns.push('<button class="btn xs red" data-act="live">▶ Lihat Live</button>');
    if (isOwner) {
      btns.push('<button class="btn xs ghost" data-act="edit">✏️ Edit</button>');
      if (f.kind === 'pin' || f.kind === 'cctv') btns.push('<button class="btn xs ghost" data-act="move">✥ Pindah</button>');
      if (f.kind === 'zone') btns.push('<button class="btn xs ghost" data-act="shape">⬠ Ubah bentuk</button>');
      if (f.kind === 'pin') btns.push('<button class="btn xs blue" data-act="send">🧭 Kirim personel</button>');
      if (f.kind === 'pin') btns.push('<button class="btn xs ghost" data-act="qr">▦ QR</button>');
      btns.push('<button class="btn xs ghost" data-act="del" style="color:var(--red)">🗑️</button>');
    }
    return html + `<div class="row" style="gap:4px;margin-top:8px">${btns.join('')}</div>`;
  }

  function renderFeatures() {
    ['zone', 'connectors', 'route', 'pin', 'cctv'].forEach((k) => groups[k].clearLayers());
    layerById.clear();
    for (const f of features) {
      const layer = MK.drawFeature(f, groups[f.kind]);
      layerById.set(f.id, layer);
      layer.bindPopup(() => MK.popupHtml(f, featureExtra(f)), { minWidth: 220 });
      layer.on('popupopen', (e) => bindPopup(e.popup, f));
      if (f.kind === 'zone') {
        const c = MK.featureCenter(f);
        for (const pid of f.props.linked_pin_ids || []) {
          const p = byId(pid);
          if (p) L.polyline([c, MK.ll(p.geometry.coordinates)], { color: f.color, weight: 1.5, dashArray: '2 6', opacity: 0.9, interactive: false }).addTo(groups.connectors);
        }
      }
    }
    // daftar di sidebar
    const list = (kind, el, cnt, icon) => {
      const items = features.filter((f) => f.kind === kind);
      $(cnt).textContent = items.length;
      $(el).innerHTML = items.map((f) => `<div class="feat" data-fid="${f.id}">
        <span class="sw" style="background:${esc(f.color)}"></span>
        <span>${kind === 'pin' ? MK.pinCat(f.category).icon : icon}</span><span class="nm">${esc(f.name)}</span></div>`).join('')
        || '<small class="muted">Belum ada</small>';
    };
    list('pin', '#listPin', '#cPin', '📍');
    list('zone', '#listZone', '#cZone', '⬠');
    list('route', '#listRoute', '#cRoute', '〰️');
    list('cctv', '#listCctv', '#cCctv', '📹');
    $$('.feat[data-fid]').forEach((el) => el.onclick = () => focusFeature(+el.dataset.fid));

    if (firstFit) { firstFit = false; setTimeout(fitAll, 300); }
  }

  function fitAll() {
    map.invalidateSize();
    const b = L.latLngBounds([[ev.lat, ev.lng]]);
    ['zone', 'route', 'pin', 'cctv'].forEach((k) => { if (groups[k].getLayers().length) b.extend(groups[k].getBounds()); });
    map.fitBounds(b.pad(0.12), { maxZoom: 19 });
  }

  function focusFeature(id) {
    const layer = layerById.get(id);
    if (!layer) return;
    if (layer.getBounds) map.fitBounds(layer.getBounds().pad(0.3), { maxZoom: 19 });
    else map.setView(layer.getLatLng(), Math.max(map.getZoom(), 18));
    setTimeout(() => {
      if (layer.openPopup) layer.openPopup(layer.getBounds ? layer.getBounds().getCenter() : undefined);
    }, 300);
  }

  function bindPopup(popup, f) {
    const el = popup.getElement();
    const on = (act, fn) => { const b = el.querySelector(`[data-act="${act}"]`); if (b) b.onclick = () => { map.closePopup(); fn(); }; };
    on('live', () => MK.playCCTV(f));
    on('edit', () => (f.kind === 'route' ? openRouteForm(f) : openFeatureForm(f.kind, f, f.geometry)));
    on('del', async () => {
      if (!(await confirmDialog(`Hapus "${esc(f.name)}" dari peta?`))) return;
      await api(`/events/${eventId}/features/${f.id}`, { method: 'DELETE' });
      toast('Dihapus', 'ok');
      await Promise.all([loadFeatures(), loadHires()]);
    });
    on('move', () => {
      const m = layerById.get(f.id);
      m.dragging.enable();
      showHint('Seret ikon ke posisi baru — tersimpan otomatis saat dilepas');
      m.once('dragend', async () => {
        m.dragging.disable(); clearTool();
        await saveFeature(f, { geometry: pt(m.getLatLng()) });
      });
    });
    on('shape', () => {
      const poly = layerById.get(f.id);
      poly.pm.enable({ allowSelfIntersection: false });
      showHint('Seret titik sudut zona untuk mengubah bentuk', { label: '💾 Simpan bentuk', onClick: async () => {
        const geom = poly.toGeoJSON().geometry;
        poly.pm.disable(); clearTool();
        await saveFeature(f, { geometry: geom });
      } });
    });
    on('send', () => openDispatch({ targetFeatureId: f.id }));
    on('qr', () => openQr(f));
  }

  async function saveFeature(f, patch) {
    try {
      await api(`/events/${eventId}/features/${f.id}`, { method: 'PUT', body: patch });
      toast('Tersimpan', 'ok');
    } catch (e) { toast(e.message, 'err'); }
    await loadFeatures();
  }

  // ---------- form pin / cctv / zona ----------
  function openFeatureForm(kind, f, geometry) {
    const isNew = !f;
    f = f || { name: '', color: kind === 'zone' ? '#f59e0b' : kind === 'cctv' ? '#0f172a' : '#1d4ed8', category: 'pos_keamanan', description: '', props: {} };
    let body = `<div class="field"><label class="req">Nama</label><input id="fName" value="${esc(f.name)}" placeholder="${
      { pin: 'mis. Pos Keamanan Gerbang Timur', zone: 'mis. Area VIP', cctv: 'mis. CCTV Pintu Utara' }[kind]}"></div>`;
    if (kind === 'pin') {
      body += `<div class="grid g2"><div class="field"><label>Kategori titik</label><select id="fCat">${meta.pin_categories.map((c) =>
        `<option value="${c.code}" data-color="${c.color}" ${c.code === f.category ? 'selected' : ''}>${c.icon} ${esc(c.name)}</option>`).join('')}</select></div>
        <div class="field"><label>Kapasitas personel</label><input id="fCap" type="number" min="0" value="${f.props.capacity || ''}"></div></div>`;
    }
    if (kind === 'cctv') {
      const st = f.props.stream_type || 'hls';
      body += `<div class="field"><label class="req">URL stream</label><input id="fUrl" value="${esc(f.props.stream_url || '')}" placeholder="https://.../stream.m3u8">
          <div class="hint">HLS (.m3u8) direkomendasikan. Kamera RTSP perlu di-relay ke HLS (mis. MediaMTX / go2rtc).</div></div>
        <div class="field"><label>Tipe stream</label><select id="fType">
          ${[['hls', 'HLS (.m3u8)'], ['mjpeg', 'MJPEG / snapshot'], ['video', 'Video MP4'], ['youtube', 'YouTube Live'], ['iframe', 'Halaman embed (iframe)']]
            .map(([v, l]) => `<option value="${v}" ${v === st ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`;
    }
    if (kind === 'zone') {
      const ring = geometry.coordinates[0];
      const linked = isNew ? pins().filter((p) => pointInPolygon(p.geometry.coordinates, ring)).map((p) => p.id) : (f.props.linked_pin_ids || []);
      body += `<div class="field"><label>Transparansi isi</label><input id="fOp" type="range" min="0.05" max="0.8" step="0.05" value="${f.props.opacity || 0.25}"></div>
        <div class="field"><label>Hubungkan dengan pin / pos</label>
          <div style="max-height:180px;overflow:auto;border:1px solid var(--line);border-radius:8px;padding:8px">
          ${pins().map((p) => `<label style="font-weight:500;display:flex;gap:8px;align-items:center"><input type="checkbox" class="fLink" value="${p.id}" ${linked.includes(p.id) ? 'checked' : ''}>
            ${MK.pinCat(p.category).icon} ${esc(p.name)} ${pointInPolygon(p.geometry.coordinates, ring) ? '<span class="badge green">di dalam zona</span>' : ''}</label>`).join('') || '<small class="muted">Belum ada pin. Buat pin terlebih dahulu untuk dihubungkan.</small>'}
          </div><div class="hint">Pin di dalam zona otomatis dicentang. Relasi ditampilkan sebagai garis putus-putus.</div></div>`;
    }
    body += `<div class="grid g2"><div class="field"><label>Warna</label><input id="fColor" type="color" value="${esc(f.color)}"></div></div>
      <div class="field"><label>Keterangan</label><textarea id="fDesc">${esc(f.description || '')}</textarea></div>`;

    const m = modal({ title: (isNew ? 'Tambah ' : 'Edit ') + { pin: 'Pin / Pos', zone: 'Zona', cctv: 'CCTV' }[kind], body,
      onClose: () => renderFeatures(),
      foot: [{ label: 'Batal', cls: 'ghost' }, { label: '💾 Simpan', cls: 'amber', onClick: async ({ el }) => {
        const props = {};
        if (kind === 'pin') props.capacity = $('#fCap', el).value || null;
        if (kind === 'cctv') { props.stream_url = $('#fUrl', el).value; props.stream_type = $('#fType', el).value; }
        if (kind === 'zone') { props.opacity = +$('#fOp', el).value; props.linked_pin_ids = $$('.fLink:checked', el).map((c) => +c.value); }
        const payload = { kind, name: $('#fName', el).value, color: $('#fColor', el).value, description: $('#fDesc', el).value,
          category: kind === 'pin' ? $('#fCat', el).value : null, geometry, props };
        if (isNew) await api(`/events/${eventId}/features`, { body: payload });
        else await api(`/events/${eventId}/features/${f.id}`, { method: 'PUT', body: payload });
        toast('Tersimpan', 'ok');
        await loadFeatures();
      } }] });
    const cat = $('#fCat', m.el);
    if (cat && isNew) cat.onchange = () => { $('#fColor', m.el).value = cat.selectedOptions[0].dataset.color; };
    if (cat && isNew) $('#fColor', m.el).value = cat.selectedOptions[0].dataset.color;
    setTimeout(() => $('#fName', m.el).focus(), 50);
  }

  // ---------- form rute ----------
  function pointOptions(selected, withCenter = true) {
    const opts = features.filter((f) => f.kind === 'pin' || f.kind === 'cctv')
      .map((f) => `<option value="${f.id}" ${f.id === selected ? 'selected' : ''}>${f.kind === 'cctv' ? '📹' : MK.pinCat(f.category).icon} ${esc(f.name)}</option>`);
    return (withCenter ? '<option value="center">⭐ Titik pusat event</option>' : '') + opts.join('');
  }
  const pointLL = (val) => (val === 'center' ? [ev.lat, ev.lng] : MK.ll(byId(+val).geometry.coordinates));

  function openRouteForm(f) {
    const isNew = !f;
    const p = f ? f.props : { mode: 'jalan', speed: 600, weight: 6, animated: true };
    const m = modal({ title: isNew ? 'Buat Rute' : 'Edit Rute', body: `
      <div class="field"><label class="req">Nama rute</label><input id="rName" value="${esc(f ? f.name : '')}" placeholder="mis. Jalur Evakuasi Utara"></div>
      ${isNew ? `<div class="grid g2">
        <div class="field"><label>Dari titik</label><select id="rFrom">${pointOptions(null)}</select></div>
        <div class="field"><label>Ke titik</label><select id="rTo">${pointOptions(null)}</select></div></div>
      <div class="field"><label>Cara membuat jalur</label><select id="rMode">
        <option value="jalan">🚶 Otomatis — ikuti jalan (jalan kaki)</option>
        <option value="kendaraan">🚗 Otomatis — ikuti jalan (kendaraan)</option>
        <option value="manual">✏️ Gambar manual di peta (jalur di dalam venue)</option>
        <option value="lurus">📏 Garis lurus</option></select></div>` : ''}
      <div class="grid g3">
        <div class="field"><label>Warna</label><input id="rColor" type="color" value="${esc(f ? f.color : '#16a34a')}"></div>
        <div class="field"><label>Ketebalan</label><input id="rWeight" type="range" min="3" max="12" value="${p.weight || 6}"></div>
        <div class="field"><label>Kecepatan animasi</label><input id="rSpeed" type="range" min="100" max="2000" step="50" value="${2100 - (p.speed || 600)}"></div>
      </div>
      <label style="font-weight:500;display:flex;gap:8px"><input type="checkbox" id="rAnim" ${p.animated !== false ? 'checked' : ''}> Animasi aliran dari titik asal ke tujuan</label>
      <div class="field" style="margin-top:12px"><label>Keterangan</label><textarea id="rDesc">${esc(f ? f.description || '' : '')}</textarea></div>`,
    foot: [{ label: 'Batal', cls: 'ghost' }, { label: isNew ? 'Lanjut ➜' : '💾 Simpan', cls: 'amber', onClick: async ({ el }) => {
      const name = $('#rName', el).value.trim();
      if (!name) throw new Error('Nama rute wajib diisi');
      const props = { speed: 2100 - +$('#rSpeed', el).value, weight: +$('#rWeight', el).value, animated: $('#rAnim', el).checked };
      const color = $('#rColor', el).value, description = $('#rDesc', el).value;
      if (!isNew) {
        await api(`/events/${eventId}/features/${f.id}`, { method: 'PUT', body: { name, color, description, props } });
        toast('Rute diperbarui', 'ok'); return loadFeatures();
      }
      const fromV = $('#rFrom', el).value, toV = $('#rTo', el).value, mode = $('#rMode', el).value;
      if (fromV === toV) throw new Error('Titik asal dan tujuan tidak boleh sama');
      const from = pointLL(fromV), to = pointLL(toV);
      Object.assign(props, { mode, from_id: fromV === 'center' ? null : +fromV, to_id: toV === 'center' ? null : +toV });
      const save = async (coords, dist) => {
        props.distance_m = dist;
        await api(`/events/${eventId}/features`, { body: { kind: 'route', name, color, description, props, geometry: { type: 'LineString', coordinates: coords } } });
        toast('Rute dibuat', 'ok');
        await loadFeatures();
      };
      if (mode === 'manual') {
        setTimeout(() => startDraw('Line', { onLine: (coords) => {
          const all = [[from[1], from[0]], ...coords, [to[1], to[0]]];
          save(all, Math.round(lengthOf(all)));
        } }, 'Gambar jalur: klik titik-titik belokan, klik dua kali untuk selesai (asal & tujuan otomatis tersambung)'), 50);
        return;
      }
      const r = await api(`/geo/route?from_lat=${from[0]}&from_lng=${from[1]}&to_lat=${to[0]}&to_lng=${to[1]}&mode=${mode}`);
      if (r.fallback) toast('Server rute jalan tidak dapat dihubungi — memakai garis lurus. Coba mode gambar manual.', 'err');
      await save(r.geometry.coordinates, r.distance_m);
    } }] });
    setTimeout(() => $('#rName', m.el).focus(), 50);
  }

  function lengthOf(coords) {
    let d = 0;
    for (let i = 1; i < coords.length; i++) d += map.distance(MK.ll(coords[i - 1]), MK.ll(coords[i]));
    return d;
  }

  // =====================================================================
  // Personel di lapangan
  // =====================================================================
  async function loadHires() {
    hires = await api(`/events/${eventId}/hires`);
    renderTeamMap();
    renderTeamPanel();
  }
  const accepted = () => hires.filter((h) => h.status === 'accepted');
  const isLive = (h) => h.last_location_at && Date.now() - new Date(h.last_location_at) < 30 * 60 * 1000;

  function hirePos(h) {
    if (isLive(h)) return [h.last_lat, h.last_lng];
    if (h.post_geometry) {
      // sebar sedikit agar personel di pos yang sama tidak bertumpuk
      const same = accepted().filter((x) => x.post_feature_id === h.post_feature_id && !isLive(x));
      const i = same.findIndex((x) => x.id === h.id);
      const [lat, lng] = MK.ll(h.post_geometry.coordinates);
      return [lat + 0.00004 * Math.sin(i * 2.1) * (i ? 1 : 0), lng + 0.00006 * Math.cos(i * 2.1) * (i ? 1 : 0) + 0.00007];
    }
    return null;
  }

  function renderTeamMap() {
    groups.team.clearLayers();
    personMarkers.clear();
    for (const h of accepted()) {
      const pos = hirePos(h);
      if (!pos) continue;
      const mk = L.marker(pos, { icon: MK.personIcon(h.photo, h.category_color, isLive(h)), zIndexOffset: 1000 })
        .bindTooltip(`${h.category_icon} ${h.full_name}`, { direction: 'top', offset: [0, -18] })
        .bindPopup(() => `<b>${esc(h.full_name)}</b><div class="muted" style="font-size:12px">${esc(h.category_name)}</div>
          <div style="font-size:12px;margin-top:4px">📍 Pos: ${esc(h.post_name || 'belum ditempatkan')}<br>
          ${isLive(h) ? `🟢 Lokasi live · ${fmt.ago(h.last_location_at)}` : '⚪ Posisi berdasarkan pos (belum mengirim lokasi)'}
          ${h.phone ? `<br>📞 ${esc(h.phone)}` : ''}
          ${h.active_dispatch ? `<br>🧭 Menuju <b>${esc(h.active_dispatch.target_label)}</b> (${esc(h.active_dispatch.status)})` : ''}</div>
          ${isOwner ? `<button class="btn xs red" style="margin-top:8px" data-send="${h.id}">🧭 Perintahkan ke titik</button>` : ''}`);
      mk.on('popupopen', (e) => {
        const b = e.popup.getElement().querySelector('[data-send]');
        if (b) b.onclick = () => { map.closePopup(); openDispatch({ hireId: h.id }); };
      });
      mk.addTo(groups.team);
      personMarkers.set(h.personnel_id, mk);
    }
    $('#cTeam').textContent = accepted().length;
    $('#listTeam').innerHTML = accepted().map((h) => `<div class="feat" data-hid="${h.id}">
        <img src="${esc(h.photo)}" style="width:26px;height:26px;border-radius:50%;object-fit:cover">
        <span class="nm">${esc(h.full_name)}<br><small class="muted">${esc(h.post_name || 'Belum ditempatkan')}</small></span>
        ${isLive(h) ? '<span title="lokasi live">🟢</span>' : ''}
        ${h.active_dispatch ? '<span title="sedang menjalankan perintah">🧭</span>' : ''}
        ${isOwner ? `<button class="btn xs ghost" data-send="${h.id}" title="Perintahkan ke titik">➜</button>` : ''}</div>`).join('')
      || '<small class="muted">Belum ada personel. Rekrut di tab Personel.</small>';
    $$('#listTeam [data-hid]').forEach((el) => el.onclick = (e) => {
      if (e.target.dataset.send) return openDispatch({ hireId: +e.target.dataset.send });
      const h = hires.find((x) => x.id === +el.dataset.hid);
      const mk = personMarkers.get(h.personnel_id);
      if (mk) { map.setView(mk.getLatLng(), 19); mk.openPopup(); } else toast('Personel belum ditempatkan dan belum mengirim lokasi');
    });
  }

  // =====================================================================
  // Dispatch
  // =====================================================================
  async function loadDispatches() {
    dispatches = await api(`/events/${eventId}/dispatches`);
    groups.dispatch.clearLayers();
    for (const d of dispatches.filter((x) => !['tiba', 'dibatalkan'].includes(x.status))) {
      const line = MK.antLine(MK.coords(d.route_geometry), d.color, { speed: 350, weight: 5, dash: [8, 14] }).addTo(groups.dispatch);
      const html = `<b>🧭 ${esc(d.full_name)}</b><div style="font-size:12px">menuju <b>${esc(d.target_label)}</b><br>
        ${fmt.dist(d.distance_m)} · ±${fmt.dur(d.duration_s)} · status <b>${esc(d.status)}</b>
        ${d.instruction ? `<br>📝 ${esc(d.instruction)}` : ''}</div>`;
      line.bindPopup(html);
      L.marker([d.target_lat, d.target_lng], { icon: MK.targetIcon() }).bindPopup(html).addTo(groups.dispatch);
    }
    renderDispatchTable();
  }

  const STATUS_BADGE = { dikirim: 'amber', diterima: 'blue', menuju: 'blue', tiba: 'green', dibatalkan: 'red' };
  function renderDispatchTable() {
    $('#dispTable').innerHTML = dispatches.map((d) => `<tr>
      <td>${fmt.dt(d.created_at)}</td>
      <td><div class="row" style="gap:8px;flex-wrap:nowrap"><img src="${esc(d.photo)}" style="width:28px;height:28px;border-radius:50%">${esc(d.full_name)}</div></td>
      <td>${esc(d.target_label)}${d.instruction ? `<br><small class="muted">${esc(d.instruction)}</small>` : ''}</td>
      <td>${fmt.dist(d.distance_m)}<br><small class="muted">${esc(d.route_mode)}</small></td>
      <td><span class="badge ${d.priority === 'darurat' ? 'red' : d.priority === 'tinggi' ? 'amber' : ''}">${esc(d.priority)}</span></td>
      <td><span class="badge ${STATUS_BADGE[d.status]}">${esc(d.status)}</span><br><small class="muted">${fmt.ago(d.updated_at)}</small></td>
      <td>${isOwner && !['tiba', 'dibatalkan'].includes(d.status) ? `<button class="btn xs ghost" data-cancel="${d.id}">Batalkan</button>` : ''}
          <button class="btn xs ghost" data-show="${d.id}">Lihat</button></td></tr>`).join('')
      || '<tr><td colspan="7" class="empty">Belum ada perintah.</td></tr>';
    $$('[data-cancel]').forEach((b) => b.onclick = async () => {
      await api(`/events/${eventId}/dispatches/${b.dataset.cancel}/cancel`, { method: 'POST' });
      toast('Perintah dibatalkan'); await Promise.all([loadDispatches(), loadHires()]);
    });
    $$('[data-show]').forEach((b) => b.onclick = () => {
      const d = dispatches.find((x) => x.id === +b.dataset.show);
      showTab('peta');
      setTimeout(() => {
        const temp = MK.antLine(MK.coords(d.route_geometry), d.color, { speed: 350 }).addTo(map);
        map.fitBounds(temp.getBounds().pad(0.3));
        setTimeout(() => map.removeLayer(temp), 8000);
      }, 120);
    });
  }

  function openDispatch({ hireId, targetFeatureId, targetLatLng } = {}) {
    if (!isOwner) return;
    const team = accepted();
    if (!team.length) return toast('Belum ada personel yang menerima tugas di event ini', 'err');
    const targets = features.filter((f) => f.kind !== 'route');
    const m = modal({ title: '🧭 Perintahkan Personel Menuju Titik', size: 'lg', body: `
      <div class="field"><label class="req">Personel</label><select id="dHire">${team.map((h) =>
        `<option value="${h.id}" ${h.id === hireId ? 'selected' : ''}>${esc(h.category_icon)} ${esc(h.full_name)} — ${esc(h.post_name || 'belum di pos')}${isLive(h) ? ' 🟢' : ''}</option>`).join('')}</select>
        <div class="hint">Titik asal = lokasi live personel (jika ada) → pos penempatan → titik pusat event.</div></div>
      <div class="field"><label class="req">Tujuan</label>
        <div class="row" style="flex-wrap:nowrap">
          <select id="dTarget"><option value="">— pilih objek di peta —</option>${targets.map((f) =>
            `<option value="${f.id}" ${f.id === targetFeatureId ? 'selected' : ''}>${f.kind === 'zone' ? '⬠' : f.kind === 'cctv' ? '📹' : MK.pinCat(f.category).icon} ${esc(f.name)}</option>`).join('')}
            ${targetLatLng ? `<option value="custom" selected>🎯 Titik dipilih (${targetLatLng.lat.toFixed(5)}, ${targetLatLng.lng.toFixed(5)})</option>` : ''}</select>
          <button class="btn ghost" id="dPick" type="button">🎯 Klik di peta</button></div></div>
      <div class="grid g3">
        <div class="field"><label>Jalur</label><select id="dMode">
          <option value="jalan">🚶 Ikuti jalan (jalan kaki)</option><option value="kendaraan">🚗 Ikuti jalan (kendaraan)</option>
          <option value="lurus">📏 Garis lurus</option><option value="manual">✏️ Gambar manual</option></select></div>
        <div class="field"><label>Prioritas</label><select id="dPrio"><option value="normal">Normal</option><option value="tinggi">Tinggi</option><option value="darurat">🚨 Darurat</option></select></div>
        <div class="field"><label>Warna rute</label><input type="color" id="dColor" value="#dc2626"></div>
      </div>
      <div class="field"><label>Instruksi</label><textarea id="dInstr" placeholder="mis. Bantu pengamanan antrean di gerbang, laporkan bila kerumunan padat."></textarea></div>`,
    foot: [{ label: 'Batal', cls: 'ghost' }, { label: '🚀 Kirim Perintah', cls: 'red', onClick: async ({ el }) => {
      const body = { hire_id: +$('#dHire', el).value, route_mode: $('#dMode', el).value, priority: $('#dPrio', el).value,
        color: $('#dColor', el).value, instruction: $('#dInstr', el).value };
      const tv = $('#dTarget', el).value;
      if (tv === 'custom') Object.assign(body, { target_lat: targetLatLng.lat, target_lng: targetLatLng.lng, target_label: 'Titik di peta' });
      else if (tv) body.target_feature_id = +tv;
      else if (body.route_mode !== 'manual') throw new Error('Pilih titik tujuan');
      const send = async () => {
        const r = await api(`/events/${eventId}/dispatches`, { body });
        toast(`Perintah terkirim ke ${r.full_name}`, 'ok');
        if (r.route_fallback) toast('Server rute jalan tidak dapat dihubungi — rute memakai garis lurus', 'err');
        await Promise.all([loadDispatches(), loadHires()]);
        showTab('peta');
        map.fitBounds(L.latLngBounds(MK.coords(r.route_geometry)).pad(0.3), { maxZoom: 19 });
      };
      if (body.route_mode === 'manual') {
        setTimeout(() => startDraw('Line', { onLine: (coords) => {
          body.geometry = JSON.stringify({ type: 'LineString', coordinates: coords });
          if (!body.target_feature_id && !body.target_lat) {
            const last = coords[coords.length - 1];
            Object.assign(body, { target_lat: last[1], target_lng: last[0], target_label: 'Titik di peta' });
          }
          send().catch((e) => toast(e.message, 'err'));
        } }, 'Gambar rute untuk personel: klik dari posisi personel hingga tujuan, klik dua kali untuk selesai'), 50);
        return;
      }
      await send();
    } }] });
    $('#dPick', m.el).onclick = () => {
      const keep = { hireId: +$('#dHire', m.el).value };
      m.close();
      showTab('peta');
      pickPoint('Klik titik tujuan personel pada peta', (ll) => openDispatch({ ...keep, targetLatLng: ll }));
    };
  }
  $('#dispatchBtn').onclick = () => openDispatch();

  // =====================================================================
  // Tab Personel: katalog + tim
  // =====================================================================
  $('#pCats').innerHTML = `<button class="active" data-c="">Semua</button>` +
    meta.personnel_categories.map((c) => `<button data-c="${c.code}">${c.icon} ${esc(c.name)}</button>`).join('');
  $$('#pCats button').forEach((b) => b.onclick = () => {
    catFilter = b.dataset.c; $$('#pCats button').forEach((x) => x.classList.toggle('active', x === b)); renderCatalog();
  });
  let st;
  $('#pSearch').oninput = () => { clearTimeout(st); st = setTimeout(renderCatalog, 200); };

  async function loadCatalog() {
    catalog = await api(`/personnel?event_id=${eventId}`);
    renderCatalog();
  }

  function categoryAvg(cat) {
    const list = catalog.filter((p) => p.category === cat);
    const out = {};
    meta.score_axes.forEach((a) => { out[a.key] = Math.round(list.reduce((s, p) => s + (p.scores[a.key] || 0), 0) / (list.length || 1)); });
    return out;
  }

  function renderCatalog() {
    const q = $('#pSearch').value.toLowerCase();
    const list = catalog.filter((p) => (!catFilter || p.category === catFilter)
      && (!q || p.full_name.toLowerCase().includes(q) || p.skills.join(' ').toLowerCase().includes(q)));
    $('#pList').innerHTML = list.map((p) => {
      const state = p.hire_status === 'accepted' ? '<span class="badge green">✔ Tim Anda</span>'
        : p.hire_status === 'pending' ? '<span class="badge amber">⏳ Menunggu jawaban</span>'
          : p.busy ? '<span class="badge red">Bertugas di event lain</span>' : '<span class="badge blue">Tersedia</span>';
      return `<div class="card p-card">
        <img class="p-photo" src="${esc(p.photo)}">
        <div class="info">
          <div class="row between" style="gap:4px"><span class="nm">${esc(p.full_name)}</span><span class="badge amber">★ ${PV.avg(p.scores)}</span></div>
          <small class="muted">${esc(p.category_icon)} ${esc(p.category_name)} · ${p.experience_years} th · ${p.height_cm}cm/${p.weight_kg}kg · ${esc(p.education_level)}</small>
          <div style="margin:4px 0">${p.skills.slice(0, 3).map((s) => `<span class="chip">${esc(s)}</span>`).join('')}</div>
          <div class="row between">${state}
            <div class="row" style="gap:4px"><button class="btn xs ghost" data-detail="${p.id}">Detail</button>
            ${isOwner && !p.hire_status && !p.busy ? `<button class="btn xs amber" data-hire="${p.id}">Hire</button>` : ''}</div></div>
        </div></div>`;
    }).join('') || '<div class="empty" style="grid-column:1/-1">Tidak ada personel.</div>';
    $$('[data-detail]').forEach((b) => b.onclick = () => openPersonnel(+b.dataset.detail));
    $$('[data-hire]').forEach((b) => b.onclick = () => hireDialog(catalog.find((p) => p.id === +b.dataset.hire)));
  }

  async function openPersonnel(pid) {
    const p = await api('/personnel/' + pid);
    const c = catalog.find((x) => x.id === pid) || {};
    const foot = [{ label: 'Tutup', cls: 'ghost' }];
    if (isOwner && !c.hire_status && !c.busy) foot.push({ label: '🤝 Hire Personel Ini', cls: 'amber', onClick: () => { hireDialog(c); } });
    PV.open(p, meta.score_axes, { foot, compare: categoryAvg(p.category) });
  }

  function hireDialog(p) {
    modal({ title: 'Hire ' + p.full_name, body: `
      <div class="row" style="flex-wrap:nowrap;gap:12px;margin-bottom:12px"><img src="${esc(p.photo)}" class="p-photo">
        <div><b>${esc(p.full_name)}</b><br><small class="muted">${esc(p.category_name)} · estimasi ${fmt.rp(p.daily_rate)}/hari</small></div></div>
      <div class="field"><label>Tawaran tarif harian (Rp)</label><input id="hRate" type="number" min="10000" step="5000" value="${p.daily_rate || ''}">
        <div class="hint">Tarif yang diajukan personel: ${fmt.rp(p.daily_rate)}/hari. Personel dapat menerima, menolak, atau menawar balik.</div></div>
      <div class="field"><label>Pesan untuk personel</label><textarea id="hMsg">Kami ingin merekrut Anda untuk event "${esc(ev.name)}" pada ${fmt.dt(ev.start_at)}. Mohon konfirmasi.</textarea></div>
      <small class="muted">Personel akan menerima notifikasi dan dapat melihat detail event sebelum menyetujui.</small>`,
    foot: [{ label: 'Batal', cls: 'ghost' }, { label: '📨 Kirim Tawaran', cls: 'amber', onClick: async ({ el }) => {
      const r = await api(`/events/${eventId}/hires`, { body: { personnel_ids: [p.id], message: $('#hMsg', el).value, offered_rate: $('#hRate', el).value } });
      if (r.created.length) toast('Tawaran terkirim. Menunggu persetujuan personel.', 'ok');
      r.skipped.forEach((s) => toast(`${s.name || 'Personel'}: ${s.reason}`, 'err'));
      $$('.modal-bg').forEach((x) => x.remove());
      await Promise.all([loadCatalog(), loadHires()]);
    } }] });
  }

  const evEnded = () => ev.status === 'selesai' || new Date(ev.end_at) < new Date();

  function offerLog(h) {
    const who = (r) => (r === 'client' ? 'Anda' : 'Personel');
    const act = { offer: 'menawarkan', counter: 'menawar', accept: 'menyetujui', reject: 'menolak' };
    return `<div class="offer-log">${(h.offers || []).map((o) => `${who(o.by_role)} ${act[o.action]}${o.amount ? ' <b>' + fmt.rp(o.amount) + '</b>' : ''}${o.note ? ' — “' + esc(o.note) + '”' : ''} <span>· ${fmt.ago(o.created_at)}</span>`).join('<br>')}</div>`;
  }

  function renderTeamPanel() {
    const by = { accepted: [], pending: [], rejected: [], cancelled: [] };
    hires.forEach((h) => by[h.status].push(h));
    const pinOpts = (sel) => '<option value="">— belum ditempatkan —</option>' + pins().map((p) =>
      `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${MK.pinCat(p.category).icon} ${esc(p.name)}</option>`).join('');
    const comm = (h) => `<div class="row" style="gap:2px">
      <button class="icon-btn" title="Chat" data-chat="${h.id}">💬</button>
      <button class="icon-btn" title="Telepon internet" data-callh="audio:${h.id}">📞</button>
      <button class="icon-btn" title="Video call" data-callh="video:${h.id}">📹</button></div>`;
    const head = (h, extra = '') => `<div class="hire-item" style="align-items:flex-start">
      <img src="${esc(h.photo)}"><div class="grow"><div class="row between" style="gap:4px"><b>${esc(h.full_name)}</b>${isOwner ? comm(h) : ''}</div>
      <small class="muted">${esc(h.category_icon)} ${esc(h.category_name)}${h.phone ? ' · 📞 ' + esc(h.phone) : ''}${h.tracking_on ? ' · <span style="color:var(--green)">● tracking</span>' : ''}</small>
      ${extra}</div>
      ${isOwner && ['accepted', 'pending'].includes(h.status) && !evEnded() ? `<button class="icon-btn" title="Batalkan" data-unhire="${h.id}">✕</button>` : ''}</div>`;

    const acceptedHtml = by.accepted.map((h) => {
      let extra = `<div style="margin-top:4px;font-size:.8rem">💰 Tarif disepakati: <b>${fmt.rp(h.agreed_rate)}</b>/hari</div>`;
      if (h.today_attendance) extra += `<div style="font-size:.78rem">🗓️ Hari ini: masuk ${h.today_attendance.check_in_at ? new Date(h.today_attendance.check_in_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '-'} · keluar ${h.today_attendance.check_out_at ? new Date(h.today_attendance.check_out_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '-'}</div>`;
      if (!evEnded()) extra += `<div style="margin-top:6px"><select data-post="${h.id}" ${isOwner ? '' : 'disabled'}>${pinOpts(h.post_feature_id)}</select></div>`;
      else {
        extra += `<div style="margin-top:6px" class="row" ><span class="stars" data-rate="${h.id}">${[1, 2, 3, 4, 5].map((n) =>
          `<button data-star="${n}" class="${(h.rating || 0) >= n ? 'on' : ''}" ${isOwner ? '' : 'disabled'}>★</button>`).join('')}</span>
          ${h.certificate_no ? `<a class="btn xs green" target="_blank" href="/sertifikat/${encodeURIComponent(h.certificate_no)}">🏅 Sertifikat</a>` : ''}</div>
          ${h.rating ? '' : '<small class="muted">Beri rating 1–5. Rating ≥ 4 otomatis menerbitkan sertifikat.</small>'}`;
      }
      return head(h, extra);
    }).join('');

    const pendingHtml = by.pending.map((h) => {
      const myTurn = h.turn === 'client';
      let extra = `<div style="margin-top:4px;font-size:.8rem">${h.initiated_by === 'personnel' ? '📝 <b>Melamar sendiri</b> · ' : ''}Tawaran terakhir: <b>${fmt.rp(h.offered_rate)}</b>/hari
        ${myTurn ? '<span class="badge amber">Giliran Anda</span>' : '<span class="badge blue">Menunggu personel</span>'}</div>${offerLog(h)}`;
      if (isOwner && myTurn) {
        extra += `<div class="row" style="gap:4px;margin-top:8px">
          <button class="btn xs green" data-neg="accept:${h.id}">✔ Setujui ${fmt.rp(h.offered_rate)}</button>
          <button class="btn xs" data-neg="counter:${h.id}">↔ Tawar</button>
          <button class="btn xs red" data-neg="reject:${h.id}">✕ Tolak</button></div>`;
      }
      return head(h, extra);
    }).join('');

    $('#teamList').innerHTML = `
      <h4 style="margin:6px 0">✔ Bertugas (${by.accepted.length})</h4>${acceptedHtml || '<small class="muted">Belum ada.</small>'}
      <h4 style="margin:14px 0 6px">⏳ Negosiasi / Menunggu (${by.pending.length})</h4>${pendingHtml || '<small class="muted">-</small>'}
      ${by.rejected.length ? `<h4 style="margin:14px 0 6px">✕ Tidak deal (${by.rejected.length})</h4>${by.rejected.map((h) => head(h, offerLog(h))).join('')}` : ''}`;

    $$('[data-post]').forEach((sel) => sel.onchange = async () => {
      try {
        await api(`/events/${eventId}/hires/${sel.dataset.post}/post`, { method: 'PUT', body: { post_feature_id: sel.value ? +sel.value : null } });
        toast('Penempatan pos disimpan', 'ok');
        await loadHires();
      } catch (e) { toast(e.message, 'err'); }
    });
    $$('[data-unhire]').forEach((b) => b.onclick = async () => {
      if (!(await confirmDialog('Batalkan hiring personel ini? Personel akan diberi tahu.'))) return;
      await api(`/events/${eventId}/hires/${b.dataset.unhire}`, { method: 'DELETE' });
      toast('Hiring dibatalkan');
      await Promise.all([loadHires(), catalog.length ? loadCatalog() : null]);
    });
    $$('[data-neg]').forEach((b) => b.onclick = () => {
      const [action, hid] = b.dataset.neg.split(':');
      const h = hires.find((x) => x.id === +hid);
      negotiateDialog(h, action);
    });
    $$('[data-rate]').forEach((box) => $$('[data-star]', box).forEach((st) => st.onclick = async () => {
      const h = hires.find((x) => x.id === +box.dataset.rate);
      const rating = +st.dataset.star;
      modal({ title: `Rating ${'★'.repeat(rating)} untuk ${h.full_name}`, body: `
        <div class="field"><label>Ulasan (opsional)</label><textarea id="rcm">${esc(h.rating_comment || '')}</textarea></div>
        <small class="muted">${rating >= 4 ? '🏅 Rating ini akan menerbitkan sertifikat apresiasi otomatis untuk personel.' : 'Sertifikat hanya terbit untuk rating 4 atau 5.'}</small>`,
      foot: [{ label: 'Batal', cls: 'ghost' }, { label: 'Simpan Rating', cls: 'amber', onClick: async ({ el }) => {
        const r = await api(`/events/${eventId}/hires/${h.id}/rate`, { body: { rating, comment: $('#rcm', el).value } });
        toast(r.certificate_no ? `Rating tersimpan — sertifikat ${r.certificate_no} terbit` : 'Rating tersimpan', 'ok');
        await loadHires();
      } }] });
    }));
    bindComm($('#teamList'));
  }

  function bindComm(root) {
    $$('[data-chat]', root).forEach((b) => b.onclick = () => {
      const h = hires.find((x) => x.id === +b.dataset.chat);
      window.Comms && Comms.openChat(h.id, { title: h.full_name, subtitle: `${h.category_name} · ${ev.name}`, photo: h.photo });
    });
    $$('[data-callh]', root).forEach((b) => b.onclick = () => {
      const [media, hid] = b.dataset.callh.split(':');
      const h = hires.find((x) => x.id === +hid);
      window.Comms && Comms.startCall(h.id, media, { name: h.full_name, photo: h.photo });
    });
  }

  function negotiateDialog(h, action) {
    if (action === 'accept') {
      return confirmDialog(`Setujui tarif <b>${fmt.rp(h.offered_rate)}</b>/hari untuk ${esc(h.full_name)}? Personel langsung masuk tim.`, { ok: 'Setujui', cls: 'green' })
        .then(async (ok) => { if (!ok) return; await api(`/events/${eventId}/hires/${h.id}/negotiate`, { body: { action } }); toast('Deal! Personel masuk tim', 'ok'); await loadHires(); })
        .catch((e) => toast(e.message, 'err'));
    }
    modal({ title: action === 'counter' ? `Tawar balik — ${h.full_name}` : `Tolak — ${h.full_name}`, body: `
      ${action === 'counter' ? `<div class="field"><label>Tarif harian yang Anda tawarkan (Rp)</label>
        <input id="ngAmt" type="number" min="10000" step="5000" value="${h.offered_rate}"><div class="hint">Tawaran terakhir: ${fmt.rp(h.offered_rate)} · tarif profil: ${fmt.rp(h.daily_rate)}</div></div>` : ''}
      <div class="field"><label>Catatan</label><input id="ngNote" placeholder="${action === 'counter' ? 'mis. termasuk makan & transport' : 'alasan (opsional)'}"></div>`,
    foot: [{ label: 'Batal', cls: 'ghost' }, { label: action === 'counter' ? 'Kirim Tawaran' : 'Tolak', cls: action === 'counter' ? 'amber' : 'red', onClick: async ({ el }) => {
      await api(`/events/${eventId}/hires/${h.id}/negotiate`, { body: { action, amount: action === 'counter' ? $('#ngAmt', el).value : undefined, note: $('#ngNote', el).value } });
      toast(action === 'counter' ? 'Tawaran balik terkirim' : 'Penawaran ditolak', 'ok');
      await loadHires();
    } }] });
  }

  // ---------- QR titik ----------
  function openQr(f) {
    modal({ title: '▦ QR Titik — ' + f.name, body: `
      <div style="text-align:center"><div style="background:#fff;display:inline-block;padding:12px;border-radius:8px;box-shadow:var(--glow-lg)">
        <img src="/api/events/${eventId}/features/${f.id}/qr" style="width:260px;height:260px;display:block"></div>
      <p class="muted">Cetak & tempel QR ini di lokasi <b>${esc(f.name)}</b>. Personel memindainya dari aplikasi mobile — waktu, ID & nama personel tercatat.</p></div>
      <h4>Riwayat scan</h4>
      <div class="table-wrap"><table class="table"><tbody>${scans.filter((x) => x.feature_id === f.id).slice(0, 20).map((x) =>
        `<tr><td>${fmt.dt(x.scanned_at)}</td><td>#${x.personnel_id} ${esc(x.personnel_name)}</td><td>${x.distance_m != null ? x.distance_m + ' m' : '-'}</td></tr>`).join('') || '<tr><td class="muted">Belum ada scan</td></tr>'}</tbody></table></div>`,
    foot: [{ label: 'Tutup', cls: 'ghost' }, { label: '🖨️ Cetak QR', cls: 'amber', onClick: () => { window.open(SE.url(`/api/events/${eventId}/qr-print?fid=${f.id}`), '_blank'); } }] });
  }

  // =====================================================================
  // Tugas khusus
  // =====================================================================
  let tasks = [];
  const TASK_ST = { aktif: 'amber', dikonfirmasi: 'blue', selesai: 'green', dibatalkan: 'red' };
  async function loadTasks() {
    tasks = await api(`/events/${eventId}/tasks`);
    $('#taskList').innerHTML = tasks.map((t) => {
      const tt = meta.task_types.find((x) => x.code === t.task_type) || {};
      return `<div class="card" style="padding:14px">
        <div class="row between"><span class="badge blue">${tt.icon || ''} ${esc(tt.name || t.task_type)}</span><span class="badge ${TASK_ST[t.status]}">${esc(t.status)}</span></div>
        <h3 style="margin:8px 0 4px">${esc(t.title)}</h3>
        ${t.subject_photo ? `<img src="${esc(t.subject_photo)}" style="width:100%;max-height:150px;object-fit:cover;border-radius:8px;margin-bottom:6px">` : ''}
        ${t.subject_name ? `<div>🎯 Subjek: <b>${esc(t.subject_name)}</b></div>` : ''}
        <div class="row" style="gap:8px;margin:6px 0"><img src="${esc(t.photo)}" style="width:26px;height:26px;border-radius:50%"> <span>${esc(t.full_name)}</span></div>
        ${t.feature_name ? `<small class="muted">📍 ${esc(t.feature_name)}</small><br>` : ''}
        ${t.start_at ? `<small class="muted">🕒 ${fmt.dt(t.start_at)}${t.end_at ? ' – ' + fmt.dt(t.end_at) : ''}</small>` : ''}
        ${t.description ? `<p style="font-size:.86rem">${esc(t.description)}</p>` : ''}
        ${isOwner && ['aktif', 'dikonfirmasi'].includes(t.status) ? `<div class="row" style="gap:6px"><button class="btn xs green" data-tst="selesai:${t.id}">✔ Selesai</button>
          <button class="btn xs red" data-tst="dibatalkan:${t.id}">Batalkan</button></div>` : ''}
      </div>`;
    }).join('') || '<div class="empty" style="grid-column:1/-1"><div class="big">🎯</div>Belum ada tugas khusus.</div>';
    $$('[data-tst]').forEach((b) => b.onclick = async () => {
      const [status, id] = b.dataset.tst.split(':');
      await api(`/events/${eventId}/tasks/${id}`, { method: 'PUT', body: { status } });
      toast('Status tugas diperbarui', 'ok'); loadTasks();
    });
  }
  $('#addTaskBtn').onclick = () => {
    if (!isOwner) return;
    if (!accepted().length) return toast('Belum ada personel yang bertugas', 'err');
    modal({ title: '🎯 Tugas Khusus Pengamanan', size: 'lg', body: `
      <div class="grid g2">
        <div class="field"><label class="req">Personel</label><select id="tkHire">${accepted().map((h) => `<option value="${h.id}">${esc(h.category_icon)} ${esc(h.full_name)}</option>`).join('')}</select></div>
        <div class="field"><label>Jenis tugas</label><select id="tkType">${meta.task_types.map((t) => `<option value="${t.code}">${t.icon} ${esc(t.name)}</option>`).join('')}</select></div>
      </div>
      <div class="field"><label class="req">Judul tugas</label><input id="tkTitle" placeholder="mis. Kawal artis dari backstage ke panggung"></div>
      <div class="grid g2">
        <div class="field"><label>Siapa / apa yang diamankan</label><input id="tkSubj" placeholder="mis. Bintang tamu, brankas tiket"></div>
        <div class="field"><label>Foto subjek</label><input id="tkPhoto" type="file" accept="image/*"></div>
        <div class="field"><label>Lokasi (titik di peta)</label><select id="tkFeat"><option value="">—</option>${features.filter((f) => f.kind !== 'route').map((f) => `<option value="${f.id}">${esc(f.name)}</option>`).join('')}</select></div>
        <div></div>
        <div class="field"><label>Mulai</label><input id="tkStart" type="datetime-local"></div>
        <div class="field"><label>Selesai</label><input id="tkEnd" type="datetime-local"></div>
      </div>
      <div class="field"><label>Instruksi detail</label><textarea id="tkDesc"></textarea></div>`,
    foot: [{ label: 'Batal', cls: 'ghost' }, { label: 'Kirim Tugas', cls: 'amber', onClick: async ({ el }) => {
      const fd = new FormData();
      fd.append('hire_id', $('#tkHire', el).value); fd.append('task_type', $('#tkType', el).value);
      fd.append('title', $('#tkTitle', el).value); fd.append('subject_name', $('#tkSubj', el).value);
      fd.append('feature_id', $('#tkFeat', el).value); fd.append('description', $('#tkDesc', el).value);
      if ($('#tkStart', el).value) fd.append('start_at', new Date($('#tkStart', el).value).toISOString());
      if ($('#tkEnd', el).value) fd.append('end_at', new Date($('#tkEnd', el).value).toISOString());
      if ($('#tkPhoto', el).files[0]) fd.append('subject_photo', $('#tkPhoto', el).files[0]);
      await api(`/events/${eventId}/tasks`, { form: fd });
      toast('Tugas khusus terkirim ke personel', 'ok'); loadTasks();
    } }] });
  };

  // =====================================================================
  // Laporan kejadian & darurat
  // =====================================================================
  let reports = [], panics = [];
  const catOf = (c) => meta.incident_categories.find((x) => x.code === c) || { icon: '📝', name: c };
  const SEV = { rendah: '#22f5a0', sedang: '#ffb020', tinggi: '#ff3b5c' };
  async function loadReports() {
    [reports, panics] = await Promise.all([api(`/events/${eventId}/reports`), api(`/events/${eventId}/panics`)]);
    renderReports();
  }
  function renderReports() {
    groups.reports.clearLayers(); groups.alerts.clearLayers();
    reports.filter((r) => r.lat && r.status !== 'selesai').forEach((r) => {
      const c = catOf(r.category);
      L.marker([r.lat, r.lng], { icon: L.divIcon({ className: '', iconSize: [30, 30], iconAnchor: [15, 15],
        html: `<div class="report-icon" style="--c:${SEV[r.severity]}">${c.icon}</div>` }) })
        .bindPopup(`<b>${c.icon} ${esc(c.name)}</b><div style="font-size:12px">${esc(r.full_name)} · ${fmt.ago(r.created_at)}</div><p>${esc(r.description)}</p>
          ${(r.photos || []).map((p) => `<a href="${esc(p)}" target="_blank"><img src="${esc(p)}" style="width:70px;height:70px;object-fit:cover;border-radius:6px;margin:2px"></a>`).join('')}`)
        .addTo(groups.reports);
    });
    const active = panics.filter((a) => a.status === 'aktif');
    active.forEach((a) => {
      L.marker([a.lat, a.lng], { icon: L.divIcon({ className: '', iconSize: [40, 40], iconAnchor: [20, 20], html: '<div class="alert-icon">🚨</div>' }), zIndexOffset: 3000 })
        .bindPopup(`<b>🚨 DARURAT — ${esc(a.full_name)}</b><div style="font-size:12px">${fmt.dt(a.created_at)}${a.phone ? ' · 📞 ' + esc(a.phone) : ''}</div>
          ${a.note ? `<p>${esc(a.note)}</p>` : ''}${isOwner ? `<button class="btn xs red" data-handle="${a.id}">Tandai ditangani</button>` : ''}`)
        .on('popupopen', (e) => { const b = e.popup.getElement().querySelector('[data-handle]'); if (b) b.onclick = () => handlePanic(a.id); })
        .addTo(groups.alerts);
    });
    $('#panicBar').innerHTML = active.length ? `<div class="panic-bar"><b style="font-family:var(--font-display);letter-spacing:.1em">🚨 SINYAL DARURAT</b>
      <span>${active.map((a) => esc(a.full_name)).join(', ')} · ${fmt.ago(active[0].created_at)}</span><div class="spacer" style="flex:1"></div>
      <button class="btn sm red" id="goPanic">Lihat lokasi</button></div>` : '';
    if (active.length) $('#goPanic').onclick = () => { showTab('peta'); setTimeout(() => map.setView([active[0].lat, active[0].lng], 19), 100); };
    siren(active.length > 0);
    const nNew = reports.filter((r) => r.status === 'baru').length + active.length;
    $('#nAlert').textContent = nNew; $('#nAlert').classList.toggle('hidden', !nNew);

    $('#panicList').innerHTML = panics.map((a) => `<div class="hire-item" style="${a.status === 'aktif' ? 'border-color:var(--red);box-shadow:0 0 12px rgba(255,59,92,.4)' : ''}">
      <img src="${esc(a.photo)}"><div class="grow"><b>${esc(a.full_name)}</b><br><small class="muted">${fmt.dt(a.created_at)}${a.phone ? ' · 📞 ' + esc(a.phone) : ''}</small>
      ${a.handled_note ? `<br><small>✔ ${esc(a.handled_note)}</small>` : ''}</div>
      ${a.status === 'aktif' ? (isOwner ? `<button class="btn xs red" data-handle="${a.id}">Tangani</button>` : '<span class="badge red">AKTIF</span>') : '<span class="badge green">ditangani</span>'}</div>`).join('')
      || '<small class="muted">Tidak ada sinyal darurat.</small>';
    $$('#panicList [data-handle]').forEach((b) => b.onclick = () => handlePanic(+b.dataset.handle));

    $('#reportList').innerHTML = reports.map((r) => {
      const c = catOf(r.category);
      return `<div class="hire-item" style="align-items:flex-start;border-left:3px solid ${SEV[r.severity]}">
        <img src="${esc(r.personnel_photo)}"><div class="grow">
        <div class="row between"><b>${c.icon} ${esc(c.name)}</b><span class="badge ${r.status === 'baru' ? 'red' : r.status === 'ditangani' ? 'amber' : 'green'}">${esc(r.status)}</span></div>
        <small class="muted">${esc(r.full_name)} · ${fmt.dt(r.created_at)} · keparahan ${esc(r.severity)}</small>
        <p style="margin:6px 0">${esc(r.description)}</p>
        <div>${(r.photos || []).map((p) => `<a href="${esc(p)}" target="_blank"><img src="${esc(p)}" style="width:84px;height:84px;object-fit:cover;border-radius:6px;margin:2px;border:1px solid var(--line-strong)"></a>`).join('')}</div>
        ${r.handler_note ? `<small>📝 ${esc(r.handler_note)}</small>` : ''}
        <div class="row" style="gap:6px;margin-top:6px">${r.lat ? `<button class="btn xs ghost" data-rmap="${r.id}">📍 Peta</button>` : ''}
          ${isOwner && r.status !== 'selesai' ? `<button class="btn xs" data-rst="${r.status === 'baru' ? 'ditangani' : 'selesai'}:${r.id}">${r.status === 'baru' ? 'Tandai ditangani' : 'Tandai selesai'}</button>` : ''}</div>
        </div></div>`;
    }).join('') || '<div class="empty">Belum ada laporan kejadian.</div>';
    $$('[data-rmap]').forEach((b) => b.onclick = () => { const r = reports.find((x) => x.id === +b.dataset.rmap); showTab('peta'); setTimeout(() => map.setView([r.lat, r.lng], 19), 100); });
    $$('[data-rst]').forEach((b) => b.onclick = async () => {
      const [status, id] = b.dataset.rst.split(':');
      await api(`/events/${eventId}/reports/${id}`, { method: 'PUT', body: { status } });
      loadReports();
    });
  }
  async function handlePanic(id) {
    modal({ title: 'Tangani sinyal darurat', body: '<div class="field"><label>Catatan / tindakan</label><input id="hn" placeholder="mis. Tim medis & 2 security menuju lokasi"></div>',
      foot: [{ label: 'Batal', cls: 'ghost' }, { label: 'Tandai ditangani', cls: 'red', onClick: async ({ el }) => {
        await api(`/events/${eventId}/panics/${id}/handle`, { body: { note: $('#hn', el).value } });
        map.closePopup(); toast('Personel diberi tahu bantuan sedang menuju', 'ok'); loadReports();
      } }] });
  }
  let sirenTimer = null, sirenCtx = null;
  function siren(on) {
    clearInterval(sirenTimer); sirenTimer = null;
    if (!on) return;
    try {
      sirenCtx = sirenCtx || new (window.AudioContext || window.webkitAudioContext)();
      const play = () => { const o = sirenCtx.createOscillator(), g = sirenCtx.createGain(); o.type = 'sawtooth';
        o.frequency.setValueAtTime(700, sirenCtx.currentTime); o.frequency.linearRampToValueAtTime(1200, sirenCtx.currentTime + 0.5);
        g.gain.value = 0.05; o.connect(g); g.connect(sirenCtx.destination); o.start(); o.stop(sirenCtx.currentTime + 0.6); };
      play(); sirenTimer = setInterval(play, 2500);
    } catch { /* audio diblokir browser */ }
  }

  // =====================================================================
  // Presensi, scan QR & jejak
  // =====================================================================
  let scans = [];
  async function loadScans() {
    scans = await api(`/events/${eventId}/scans`);
    $('#scanTable').innerHTML = scans.map((x) => `<tr><td>${fmt.dt(x.scanned_at)}</td><td>${esc(x.feature_name)}</td>
      <td><div class="row" style="gap:6px;flex-wrap:nowrap"><img src="${esc(x.photo)}" style="width:24px;height:24px;border-radius:50%">#${x.personnel_id} ${esc(x.personnel_name)}</div></td>
      <td>${x.distance_m != null ? x.distance_m + ' m' : '-'}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">Belum ada scan</td></tr>';
  }
  async function loadAttendance() {
    const r = await api(`/events/${eventId}/attendance`);
    $('#radiusInfo').textContent = `Radius presensi: ${r.radius_m} m dari titik pusat`;
    const t = (d) => (d ? new Date(d).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '—');
    $('#attTable').innerHTML = r.rows.map((a) => `<tr><td>${fmt.date(a.work_date)}</td><td>${esc(a.category_icon)} ${esc(a.full_name)}</td>
      <td>${t(a.check_in_at)}${a.check_in_distance_m != null ? `<br><small class="muted">${a.check_in_distance_m} m</small>` : ''}${a.check_in_photo ? ` <a href="${esc(a.check_in_photo)}" target="_blank">📷</a>` : ''}</td>
      <td>${t(a.check_out_at)}${a.check_out_distance_m != null ? `<br><small class="muted">${a.check_out_distance_m} m</small>` : ''}${a.check_out_photo ? ` <a href="${esc(a.check_out_photo)}" target="_blank">📷</a>` : ''}</td></tr>`).join('')
      || '<tr><td colspan="4" class="empty">Belum ada presensi</td></tr>';
    if (!radiusCircle) radiusCircle = L.circle([ev.lat, ev.lng], { radius: r.radius_m, color: '#00e5ff', weight: 1, dashArray: '4 8', fillOpacity: 0.03, interactive: false }).addTo(map);
  }
  let radiusCircle = null;
  async function loadTracks() {
    const tr = await api(`/events/${eventId}/tracks?hours=3`);
    groups.tracks.clearLayers();
    tr.forEach((t) => {
      const h = hires.find((x) => x.personnel_id === t.personnel_id);
      if (t.coords.length > 1) L.polyline(t.coords.map(MK.ll), { color: (h && h.category_color !== '#111827' && h.category_color) || '#00e5ff', weight: 2, opacity: 0.7, dashArray: '2 6', lineJoin: 'round', lineCap: 'round' }).addTo(groups.tracks);
    });
  }
  $('#printQrBtn').href = `/api/events/${eventId}/qr-print`;

  // =====================================================================
  // Chat
  // =====================================================================
  async function loadThreads() {
    const th = await api(`/chat/threads?event_id=${eventId}`);
    const unread = th.reduce((a, t) => a + t.unread, 0);
    $('#nChat').textContent = unread; $('#nChat').classList.toggle('hidden', !unread);
    $('#threadList').innerHTML = th.map((t) => `<div class="hire-item">
      <img src="${esc(t.personnel_photo)}"><div class="grow"><b>${esc(t.personnel_name)}</b> ${t.status === 'pending' ? '<span class="badge amber">negosiasi</span>' : ''}
      ${t.unread ? `<span class="badge red">${t.unread} baru</span>` : ''}<br>
      <small class="muted">${t.last_message ? esc((t.last_message.sender_role === 'client' ? 'Anda: ' : '') + (t.last_message.body || '[foto]')).slice(0, 90) + ' · ' + fmt.ago(t.last_message.created_at) : 'Belum ada pesan'}</small></div>
      <div class="row" style="gap:2px"><button class="icon-btn" data-chat="${t.hire_id}">💬</button>
      <button class="icon-btn" data-callh="audio:${t.hire_id}">📞</button><button class="icon-btn" data-callh="video:${t.hire_id}">📹</button></div></div>`).join('')
      || '<div class="empty">Belum ada personel di event ini.</div>';
    bindComm($('#threadList'));
  }

  // =====================================================================
  // Tab Detail
  // =====================================================================
  function renderDetail() {
    const ph = eventPhase(ev);
    $('#detailCard').innerHTML = `
      ${ev.cover_photo ? `<img src="${esc(ev.cover_photo)}" style="width:100%;max-height:260px;object-fit:cover;border-radius:8px;margin-bottom:12px">` : ''}
      <h2>${esc(ev.name)}</h2>
      <p>${esc(ev.description || '')}</p>
      <dl class="kv">
        <dt>Status</dt><dd><span class="badge ${ph.cls}">${ph.label}</span></dd>
        <dt>Jenis</dt><dd>${esc(ev.type_icon || '')} ${esc(ev.type_name || '-')}</dd>
        <dt>Ukuran</dt><dd>${esc(ev.size_label)} (${ev.token_cost} token)</dd>
        <dt>Mulai</dt><dd>${fmt.dt(ev.start_at)}</dd><dt>Selesai</dt><dd>${fmt.dt(ev.end_at)}</dd>
        <dt>Alamat</dt><dd>${esc(ev.address || '-')}</dd>
        <dt>Koordinat</dt><dd>${ev.lat.toFixed(6)}, ${ev.lng.toFixed(6)}</dd>
        <dt>Dibuat</dt><dd>${fmt.dt(ev.created_at)}</dd>
      </dl>`;
    $('#docList').innerHTML = ev.documents.length ? ev.documents.map((d) => `<div class="row between" style="padding:8px 0;border-bottom:1px solid var(--line)">
      <span>📎 ${esc(d.original_name)} <small class="muted">${d.size_bytes ? (d.size_bytes / 1024).toFixed(0) + ' KB' : ''}</small></span>
      <a class="btn xs ghost" href="${esc(d.file_path)}" target="_blank" download="${esc(d.original_name)}">Unduh</a></div>`).join('')
      : '<p class="muted">Belum ada dokumen. Tambahkan lewat Edit Event.</p>';
    $('#editBtn').href = '/client/buat-event.html?id=' + ev.id;
    const active = ev.status === 'aktif' && isOwner;
    ['#editBtn', '#finishBtn', '#cancelBtn'].forEach((s) => $(s).classList.toggle('hidden', !active));
  }
  const setStatus = async (status, msg) => {
    if (!(await confirmDialog(msg))) return;
    await api(`/events/${eventId}/status`, { body: { status } });
    ev = await api('/events/' + eventId);
    renderHeader(); renderDetail(); toast('Status event diperbarui', 'ok');
  };
  $('#finishBtn').onclick = () => setStatus('selesai', 'Tandai event ini sebagai selesai?');
  $('#cancelBtn').onclick = () => setStatus('dibatalkan', 'Batalkan event? Semua hiring & perintah aktif ikut dibatalkan.');

  // =====================================================================
  // Muat data + realtime
  // =====================================================================
  await loadHires();
  await loadScans();
  await loadFeatures();
  await loadDispatches();
  await Promise.all([loadReports(), loadTasks(), loadAttendance(), loadTracks(), loadThreads()]);
  renderTeamPanel();
  renderDetail();
  showTab(qs('tab') || 'peta');
  setTimeout(fitAll, 500);

  const socket = SE.getSocket();
  if (socket) {
    const join = () => socket.emit('join-event', eventId);
    socket.on('connect', join); join();
    let ft, ht;
    socket.on('feature:changed', () => { clearTimeout(ft); ft = setTimeout(loadFeatures, 400); });
    socket.on('hire:changed', () => { clearTimeout(ht); ht = setTimeout(() => { loadHires(); if (catalog.length) loadCatalog(); }, 300); });
    socket.on('dispatch:changed', () => { loadDispatches(); loadHires(); });
    socket.on('report:new', (r) => { toast(`📝 Laporan baru dari ${r.full_name}`, 'err'); loadReports(); });
    socket.on('report:changed', () => loadReports());
    socket.on('panic:new', (a) => { toast(`🚨 DARURAT: ${a.full_name} menekan panic button!`, 'err'); loadReports(); });
    socket.on('panic:changed', () => loadReports());
    socket.on('task:changed', () => loadTasks());
    socket.on('attendance:changed', () => { loadAttendance(); loadHires(); });
    socket.on('checkpoint:scan', (x) => { toast(`▦ ${x.personnel_name} scan di "${x.feature_name}"`); loadScans().then(renderFeatures); });
    socket.on('personnel:tracking', () => loadHires());
    document.addEventListener('chat:message', () => loadThreads());
    setInterval(loadTracks, 60000);
    socket.on('personnel:location', (loc) => {
      const h = hires.find((x) => x.personnel_id === loc.personnel_id && x.status === 'accepted');
      if (!h) return;
      Object.assign(h, { last_lat: loc.lat, last_lng: loc.lng, last_location_at: loc.at });
      const mk = personMarkers.get(loc.personnel_id);
      if (mk) { mk.setLatLng([loc.lat, loc.lng]); mk.setIcon(MK.personIcon(h.photo, h.category_color, true)); }
      else renderTeamMap();
    });
  }
})().catch((e) => { if (e.message !== 'redirect') SE.toast(e.message, 'err'); });
