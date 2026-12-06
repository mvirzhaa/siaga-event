/* SiagaEvent — helper peta (Leaflet + ant-path + CCTV player) */
(function () {
  const { esc, modal } = window.SE;
  let META = { pin_categories: [] };

  const MK = {};
  MK.setMeta = (m) => { META = m; };
  MK.pinCat = (code) => META.pin_categories.find((c) => c.code === code) || { code: 'lainnya', name: 'Lainnya', icon: '📍', color: '#475569' };

  // Peta dasar: OpenStreetMap (Leaflet). Default "OSM Neon" = tile OSM asli yang digelapkan lewat CSS
  // sehingga detail jalan/bangunan OSM tetap terlihat namun serasi dengan tema neon.
  const OSM_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
  MK.baseLayers = () => ({
    'OSM Neon (gelap)': L.tileLayer(OSM_URL, { maxZoom: 21, maxNativeZoom: 19, attribution: OSM_ATTR, className: 'tiles-neon' }),
    'OpenStreetMap': L.tileLayer(OSM_URL, { maxZoom: 21, maxNativeZoom: 19, attribution: OSM_ATTR }),
    'OSM Humanitarian': L.tileLayer('https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png', { maxZoom: 21, maxNativeZoom: 19, attribution: OSM_ATTR + ' · HOT' }),
    'CARTO Gelap': L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', { maxZoom: 21, maxNativeZoom: 20, attribution: OSM_ATTR + ' &copy; CARTO' }),
    'Satelit (Esri)': L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 21, maxNativeZoom: 19, attribution: 'Imagery &copy; Esri' }),
  });

  MK.baseMap = (el, { center = [-6.595, 106.8], zoom = 15, zoomControl = true } = {}) => {
    const map = L.map(el, { zoomControl, maxZoom: 21 }).setView(center, zoom);
    const layers = MK.baseLayers();
    let saved = null;
    try { saved = localStorage.getItem('se_basemap'); } catch { /* storage diblokir */ }
    const first = layers[saved] ? saved : 'OSM Neon (gelap)';
    layers[first].addTo(map);
    L.control.layers(layers, null, { position: 'topright' }).addTo(map);
    map.on('baselayerchange', (e) => { try { localStorage.setItem('se_basemap', e.name); } catch { /* */ } });
    L.control.scale({ imperial: false }).addTo(map);

    // beri tahu bila peta dasar gagal dimuat (mis. tanpa internet / domain diblokir jaringan kantor)
    let errs = 0, warned = false;
    Object.values(layers).forEach((l) => l.on('tileerror', () => {
      if (++errs >= 6 && !warned) {
        warned = true;
        SE.toast('Peta dasar OpenStreetMap tidak dapat dimuat — periksa koneksi internet / firewall (tile.openstreetmap.org).', 'err');
      }
    }));
    return map;
  };

  MK.pinIcon = (category, color) => {
    const c = MK.pinCat(category);
    return L.divIcon({ className: '', iconSize: [34, 34], iconAnchor: [17, 34], popupAnchor: [0, -30],
      html: `<div class="pin-icon" style="background:${esc(color || c.color)};--c:${esc(color || c.color)}"><span>${c.icon}</span></div>` });
  };
  MK.cctvIcon = () => L.divIcon({ className: '', iconSize: [32, 32], iconAnchor: [16, 16], html: '<div class="cctv-icon">📹</div>' });
  MK.personIcon = (photo, color, live) => L.divIcon({ className: '', iconSize: [38, 38], iconAnchor: [19, 19],
    html: `<div class="person-icon ${live ? 'live' : ''}" style="--c:${esc(color || '#2563eb')};background-image:url('${esc(photo || '')}')"></div>` });
  MK.targetIcon = () => L.divIcon({ className: '', iconSize: [30, 30], iconAnchor: [15, 28], html: '<div class="target-icon">🎯</div>' });

  /** GeoJSON [lng,lat] -> Leaflet [lat,lng] */
  MK.ll = (c) => [c[1], c[0]];
  MK.coords = (geom) => (geom.type === 'Point' ? MK.ll(geom.coordinates)
    : geom.type === 'LineString' ? geom.coordinates.map(MK.ll) : geom.coordinates[0].map(MK.ll));

  MK.featureCenter = (f) => {
    const g = f.geometry;
    if (g.type === 'Point') return MK.ll(g.coordinates);
    const pts = MK.coords(g);
    if (g.type === 'LineString') return pts[pts.length - 1];
    return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  };

  /** Garis rute beranimasi mengalir dari asal ke tujuan */
  MK.antLine = (latlngs, color, { speed = 600, weight = 6, animated = true, dash = [12, 22] } = {}) => {
    const group = L.featureGroup();
    // garis dasar transparan agar mudah diklik & terlihat tebal
    L.polyline(latlngs, { color, weight: weight + 10, opacity: 0.12, lineJoin: 'round', lineCap: 'round', smoothFactor: 1.5 }).addTo(group);
    L.polyline(latlngs, { color, weight: weight + 4, opacity: 0.22, lineJoin: 'round', lineCap: 'round', smoothFactor: 1.5 }).addTo(group);
    if (animated && L.polyline.antPath) {
      L.polyline.antPath(latlngs, { color, pulseColor: '#ffffff', weight, opacity: 0.95, delay: speed, dashArray: dash,
        hardwareAccelerated: true, paused: false, reverse: false, lineJoin: 'round', lineCap: 'round', smoothFactor: 1.5 }).addTo(group);
    } else {
      L.polyline(latlngs, { color, weight, opacity: 0.9, lineJoin: 'round', lineCap: 'round' }).addTo(group);
    }
    // penanda asal & tujuan
    L.circleMarker(latlngs[0], { radius: 6, color: '#000', weight: 2, fillColor: color, fillOpacity: 1 }).addTo(group);
    L.circleMarker(latlngs[latlngs.length - 1], { radius: 8, color, weight: 3, fillColor: '#000', fillOpacity: 1 }).addTo(group);
    return group;
  };

  /** Render satu fitur ke grup layer */
  MK.drawFeature = (f, group) => {
    let layer;
    if (f.kind === 'pin') {
      layer = L.marker(MK.ll(f.geometry.coordinates), { icon: MK.pinIcon(f.category, f.color), title: f.name });
    } else if (f.kind === 'cctv') {
      layer = L.marker(MK.ll(f.geometry.coordinates), { icon: MK.cctvIcon(), title: f.name });
    } else if (f.kind === 'zone') {
      layer = L.polygon(MK.coords(f.geometry), { color: f.color, weight: 2.5, fillColor: f.color,
        fillOpacity: (f.props && f.props.opacity) || 0.25, className: 'neon-zone', lineJoin: 'round', lineCap: 'round' });
    } else if (f.kind === 'route') {
      const p = f.props || {};
      layer = MK.antLine(MK.coords(f.geometry), f.color, { speed: p.speed || 600, weight: p.weight || 6, animated: p.animated !== false });
    }
    layer.feature_ = f;
    layer.addTo(group);
    return layer;
  };

  MK.popupHtml = (f, extra = '') => {
    const kindLabel = { pin: MK.pinCat(f.category).name, zone: 'Zona / Kawasan', route: 'Rute', cctv: 'CCTV' }[f.kind];
    return `<div style="min-width:190px"><b>${esc(f.name)}</b><div class="muted" style="font-size:12px">${esc(kindLabel)}</div>
      ${f.description ? `<div style="margin-top:6px">${esc(f.description)}</div>` : ''}${extra}</div>`;
  };

  // ---------- CCTV ----------
  function youtubeEmbed(url) {
    const m = url.match(/(?:youtu\.be\/|v=|live\/|embed\/)([\w-]{11})/);
    return m ? `https://www.youtube.com/embed/${m[1]}?autoplay=1&mute=1` : url;
  }

  MK.playCCTV = (f) => {
    const p = f.props || {};
    const url = p.stream_url;
    let html;
    switch (p.stream_type) {
      case 'mjpeg': html = `<img src="${esc(url)}" style="width:100%;border-radius:8px;background:#000" alt="CCTV">`; break;
      case 'iframe': html = `<iframe src="${esc(url)}" style="width:100%;aspect-ratio:16/9;border:0;border-radius:8px" allow="autoplay; fullscreen"></iframe>`; break;
      case 'youtube': html = `<iframe src="${esc(youtubeEmbed(url))}" style="width:100%;aspect-ratio:16/9;border:0;border-radius:8px" allow="autoplay; fullscreen" allowfullscreen></iframe>`; break;
      default: html = `<video id="cctvVideo" controls autoplay muted playsinline style="width:100%;border-radius:8px;background:#000;aspect-ratio:16/9"></video>`;
    }
    const m = modal({ title: '📹 ' + f.name, size: 'lg',
      body: `<div style="position:relative">${html}<span class="badge red" style="position:absolute;top:10px;left:10px">● LIVE</span></div>
        <div class="row between" style="margin-top:10px"><small class="muted">${esc(url)}</small>
        <small class="muted">${new Date().toLocaleString('id-ID')}</small></div>`,
      onClose: () => { if (m && m.hls) m.hls.destroy(); } });
    const video = m.el.querySelector('#cctvVideo');
    if (video) {
      if ((p.stream_type === 'hls' || /\.m3u8/i.test(url)) && window.Hls && Hls.isSupported()) {
        m.hls = new Hls({ liveDurationInfinity: true });
        m.hls.loadSource(url);
        m.hls.attachMedia(video);
        m.hls.on(Hls.Events.ERROR, (_e, d) => { if (d.fatal) SE.toast('Stream CCTV tidak dapat diputar: ' + d.details, 'err'); });
      } else {
        video.src = url; // HLS native (Safari) / MP4
      }
    }
    return m;
  };

  window.MK = MK;
})();
