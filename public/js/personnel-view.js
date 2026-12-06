/* Tampilan detail personel + spider/radar chart (dipakai client, admin, personel) */
(function () {
  const { esc, fmt, modal } = window.SE;
  const PV = {};

  PV.age = (d) => {
    if (!d) return '-';
    const b = new Date(d), n = new Date();
    let a = n.getFullYear() - b.getFullYear();
    if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) a--;
    return a;
  };
  PV.bmi = (h, w) => (h && w ? (w / (h / 100) ** 2).toFixed(1) : '-');
  PV.avg = (scores) => {
    const v = Object.values(scores || {});
    return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : 0;
  };

  PV.radar = (canvas, scores, axes, color = '#00e5ff', compare) => {
    if (!/^#[0-9a-f]{6}$/i.test(color) || color === '#111827') color = '#00e5ff';
    const hexA = (c, a) => c + Math.round(a * 255).toString(16).padStart(2, '0');
    const datasets = [{
      label: 'Kemampuan', data: axes.map((a) => (scores || {})[a.key] || 0),
      backgroundColor: hexA(color.length === 7 ? color : '#f59e0b', 0.25), borderColor: color, borderWidth: 2,
      pointBackgroundColor: color, pointRadius: 3,
    }];
    if (compare) datasets.push({ label: 'Rata-rata kategori', data: axes.map((a) => compare[a.key] || 0),
      backgroundColor: 'rgba(100,116,139,.08)', borderColor: '#ffb020', borderDash: [4, 4], borderWidth: 1.5, pointRadius: 0 });
    return new Chart(canvas, {
      type: 'radar',
      data: { labels: axes.map((a) => a.label), datasets },
      options: {
        responsive: true, maintainAspectRatio: true,
        scales: { r: { min: 0, max: 100, ticks: { stepSize: 20, backdropColor: 'transparent', color: '#4d7a8d', font: { size: 9 } },
          pointLabels: { color: '#bdefff', font: { size: 11, weight: '600' } }, grid: { color: 'rgba(0,229,255,.18)' }, angleLines: { color: 'rgba(0,229,255,.25)' } } },
        plugins: { legend: { display: !!compare, position: 'bottom', labels: { color: '#bdefff' } } },
      },
    });
  };

  PV.scoreBars = (scores, axes) => axes.map((a) => `<div style="margin-bottom:6px">
      <div class="row between" style="font-size:.78rem"><span>${esc(a.label)}</span><b>${(scores || {})[a.key] ?? '-'}</b></div>
      <div class="score-bar"><i style="width:${(scores || {})[a.key] || 0}%"></i></div></div>`).join('');

  PV.detailHtml = (p) => `
    <div class="grid" style="grid-template-columns:minmax(0,1fr) 320px;gap:22px">
      <div>
        <div class="row" style="gap:16px;align-items:flex-start;flex-wrap:nowrap">
          <img src="${esc(p.photo)}" style="width:110px;height:110px;border-radius:8px;object-fit:cover;background:#0a1828;border:1px solid var(--neon);box-shadow:var(--glow-lg)">
          <div>
            <span class="badge" style="background:${esc(p.category_color)};color:#fff">${esc(p.category_icon)} ${esc(p.category_name)}</span>
            <h2 style="margin:6px 0 2px">${esc(p.full_name)}</h2>
            <div class="muted">${p.gender === 'P' ? 'Perempuan' : 'Laki-laki'} · ${PV.age(p.birth_date)} tahun · Pengalaman ${p.experience_years} tahun</div>
            ${p.daily_rate ? `<div style="margin-top:6px"><b>${fmt.rp(p.daily_rate)}</b> <small class="muted">/ hari (estimasi)</small></div>` : ''}
            ${p.jobs_done !== undefined ? `<small class="muted">✔ ${p.jobs_done} tugas event diselesaikan di platform</small>` : ''}
          </div>
        </div>
        ${p.bio ? `<p style="margin-top:14px">${esc(p.bio)}</p>` : ''}

        <div class="section-title">Pendidikan</div>
        <dl class="kv"><dt>Jenjang</dt><dd>${esc(p.education_level)}</dd><dt>Institusi</dt><dd>${esc(p.education_institution)}</dd>
          <dt>Jurusan</dt><dd>${esc(p.education_major || '-')}</dd><dt>Tahun lulus</dt><dd>${esc(p.graduation_year || '-')}</dd></dl>

        <div class="section-title">Postur & Kesehatan</div>
        <dl class="kv"><dt>Tinggi / Berat</dt><dd>${p.height_cm} cm / ${p.weight_kg} kg <small class="muted">(BMI ${PV.bmi(p.height_cm, p.weight_kg)})</small></dd>
          <dt>Golongan darah</dt><dd>${esc(p.blood_type)}</dd><dt>Status kesehatan</dt><dd>${esc(p.health_status)}</dd>
          <dt>Cek kesehatan terakhir</dt><dd>${fmt.date(p.last_health_check)}</dd>
          ${p.medical_notes !== undefined && p.medical_notes ? `<dt>Catatan medis</dt><dd>${esc(p.medical_notes)}</dd>` : ''}</dl>

        <div class="section-title">Keahlian</div>
        <div>${(p.skills || []).map((s) => `<span class="chip">${esc(s)}</span>`).join('')}</div>

        <div class="section-title">Kemampuan Bahasa</div>
        <div>${(p.languages || []).map((l) => `<span class="chip">🗣️ ${esc(l.lang)} — <b>${esc(l.level)}</b></span>`).join('')}</div>

        <div class="section-title">Sertifikat</div>
        ${(p.certificates || []).map((c) => `<div class="row between" style="padding:6px 0;border-bottom:1px dashed var(--line)">
            <div>🎖️ <b>${esc(c.name)}</b> <small class="muted">— ${esc(c.issuer || '')}</small></div>
            <div class="row" style="gap:6px"><small>${esc(c.year || '')}</small>${c.file_path ? `<a href="${esc(c.file_path)}" target="_blank" class="btn xs ghost">Lihat</a>` : ''}</div></div>`).join('') || '<small class="muted">-</small>'}

        <div class="section-title">Pengalaman Kerja</div>
        ${(p.experiences || []).map((x) => `<div style="padding:6px 0 6px 12px;border-left:3px solid var(--amber);margin-bottom:8px">
            <b>${esc(x.title)}</b> <small class="muted">· ${esc(x.organization || '')}</small><br>
            <small class="muted">${x.year_start || '?'} – ${x.year_end || 'sekarang'}</small>
            ${x.description ? `<div style="font-size:.84rem">${esc(x.description)}</div>` : ''}</div>`).join('') || '<small class="muted">-</small>'}
      </div>
      <div>
        <div class="card" style="padding:12px">
          <h3 style="text-align:center">Spider Chart Kemampuan</h3>
          <canvas id="pvRadar"></canvas>
          <div style="text-align:center;margin:8px 0"><span class="badge amber">Skor rata-rata ${PV.avg(p.scores)}</span></div>
          <div id="pvBars"></div>
        </div>
      </div>
    </div>`;

  /** Buka modal detail; actionsFoot = tombol footer */
  PV.open = (p, axes, { foot = [], compare } = {}) => {
    const m = modal({ title: 'Profil Personel', size: 'xl', body: PV.detailHtml(p), foot });
    PV.radar(m.el.querySelector('#pvRadar'), p.scores, axes, '#00e5ff', compare);
    m.el.querySelector('#pvBars').innerHTML = PV.scoreBars(p.scores, axes);
    return m;
  };

  window.PV = PV;
})();
