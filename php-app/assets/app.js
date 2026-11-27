'use strict';

// ── Formatting ──────────────────────────────────────────────────────────────
const fmtEUR = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const fmtPct = new Intl.NumberFormat('fr-FR', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });

function formatEUR(v) { return fmtEUR.format(Math.ceil(v)); }
function formatPct(v) { return v == null ? '—' : fmtPct.format(v); }
function resteClass(v, grand = false) {
  if (grand) return v < 0 ? 'num gt-negative' : 'num gt-positive';
  return v < 0 ? 'num reste-negative' : 'num reste-positive';
}

// ── Date ────────────────────────────────────────────────────────────────────
function formatDateFr() {
  return new Date().toLocaleDateString('fr-FR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

// ── State ────────────────────────────────────────────────────────────────────
let data = null;        // BudgetResponse
let selectedService = null; // null = Global

// ── Init ─────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('header-date').textContent = formatDateFr();

  const logo = document.getElementById('header-logo');
  const logoFb = document.getElementById('header-logo-fallback');
  logo.onerror = () => { logo.style.display = 'none'; logoFb.style.display = ''; };

  const pdfLogo = document.getElementById('pdf-logo');
  const pdfLogoFb = document.getElementById('pdf-logo-fallback');
  pdfLogo.onerror = () => { pdfLogo.style.display = 'none'; pdfLogoFb.style.display = ''; };

  loadData();
});

async function loadData() {
  try {
    const res = await fetch('api/budget.php');
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `HTTP ${res.status}`);
    }
    data = await res.json();
    renderAll();
  } catch (e) {
    document.getElementById('state-loading').style.display = 'none';
    const errEl = document.getElementById('state-error');
    errEl.style.display = 'flex';
    document.getElementById('error-message').textContent = `Erreur : ${e.message}`;
  }
}

// ── Render orchestration ─────────────────────────────────────────────────────
function renderAll() {
  document.getElementById('state-loading').style.display = 'none';
  document.getElementById('dashboard').style.display = '';

  renderFilters();
  renderWarnings();
  renderKpis();
  renderProgress();
  renderDetailSection();
  renderFooter();
  restoreComment();
}

function currentTotals() {
  if (!selectedService) return data.global;
  return data.services.find(s => s.service === selectedService) || data.global;
}

function currentServices() {
  if (!selectedService) return data.services;
  const s = data.services.find(sv => sv.service === selectedService);
  return s ? [s] : [];
}

// ── Filters ──────────────────────────────────────────────────────────────────
function renderFilters() {
  const el = document.getElementById('filters');
  const btn = (label, svc) => {
    const b = document.createElement('button');
    b.className = 'filter-btn' + (svc === selectedService ? ' active' : '');
    b.textContent = label;
    b.onclick = () => { selectedService = svc; renderAll(); };
    return b;
  };
  el.innerHTML = '';
  el.appendChild(btn('Global', null));
  data.services.forEach(s => el.appendChild(btn(s.service, s.service)));

  // Export PDF button
  const exportBtn = document.createElement('button');
  exportBtn.className = 'filter-btn export-btn';
  exportBtn.textContent = '⬇ Exporter PDF';
  exportBtn.onclick = exportPdf;
  el.appendChild(exportBtn);
}

// ── Warnings ─────────────────────────────────────────────────────────────────
function renderWarnings() {
  const block = document.getElementById('warnings-block');
  const list  = document.getElementById('warnings-list');
  if (!data.warnings || data.warnings.length === 0) { block.style.display = 'none'; return; }
  block.style.display = '';
  list.innerHTML = data.warnings.map(w => `<li>${esc(w)}</li>`).join('');
}

// ── KPI cards ─────────────────────────────────────────────────────────────────
function renderKpis() {
  const t = currentTotals();
  const grid = document.getElementById('kpi-grid');
  grid.innerHTML = [
    { label: 'Budget dédié',      value: t.budgetDedie,    over: false },
    { label: 'Consommé',          value: t.consomme,       over: false },
    { label: 'Fléché',            value: t.fleche,         over: false },
    { label: 'Reste à dépenser',  value: t.resteADepenser, over: t.isOverBudget },
  ].map(({ label, value, over }) => `
    <div class="kpi-card${over ? ' over-budget' : ''}">
      <div class="kpi-label">${label}</div>
      <div class="kpi-value${over ? ' negative' : ''}">${formatEUR(value)}</div>
    </div>`).join('');
}

// ── Progress bar ──────────────────────────────────────────────────────────────
function renderProgress() {
  const t = currentTotals();
  const el = document.getElementById('progress-section');
  if (t.avancement == null) {
    el.innerHTML = `<div class="progress-label"><span class="progress-title">Avancement</span></div>
      <div class="progress-na">Non calculable (budget dédié = 0)</div>`;
    return;
  }
  const pct    = Math.min(t.avancement, 1.5);
  const over   = t.avancement > 1;
  const width  = Math.min(pct / 1.5 * 100, 100).toFixed(1);
  el.innerHTML = `
    <div class="progress-label">
      <span class="progress-title">Avancement (Consommé + Fléché / Budget dédié)</span>
      <span class="progress-pct${over ? ' over' : ''}">${formatPct(t.avancement)}</span>
    </div>
    <div class="progress-bar-bg">
      <div class="progress-bar-fill${over ? ' over' : ''}" style="width:${width}%"></div>
    </div>`;
}

// ── Comment textarea ───────────────────────────────────────────────────────────
function commentKey() { return 'budget-comment-' + (selectedService || 'global'); }

function restoreComment() {
  const ta = document.getElementById('comment-textarea');
  try { ta.value = sessionStorage.getItem(commentKey()) || ''; } catch {}
  ta.oninput = () => { try { sessionStorage.setItem(commentKey(), ta.value); } catch {} };
}

// ── Detail section ────────────────────────────────────────────────────────────
function renderDetailSection(forceOpen = false) {
  const el      = document.getElementById('detail-section');
  const svcs    = currentServices();
  const isGlobal = !selectedService;

  if (svcs.length === 0) {
    el.innerHTML = `<div class="detail-section"><h3 class="detail-title">Détail des dépenses</h3>
      <p style="color:var(--muted);font-size:13px">Aucune donnée pour cette sélection.</p></div>`;
    return;
  }

  const rows = svcs.map(s => renderServiceRows(s, isGlobal, forceOpen)).join('');
  const grandBudget  = svcs.reduce((a, s) => a + s.budgetDedie, 0);
  const grandConso   = svcs.reduce((a, s) => a + s.consomme, 0);
  const grandFleche  = svcs.reduce((a, s) => a + s.fleche, 0);
  const grandReste   = grandBudget - grandConso - grandFleche;
  const grandTotalRow = isGlobal ? `
    <tr class="row-grand-total">
      <td>TOTAL GÉNÉRAL</td><td></td>
      <td class="num">${formatEUR(grandBudget)}</td>
      <td class="num">${formatEUR(grandConso)}</td>
      <td class="num">${formatEUR(grandFleche)}</td>
      <td class="${resteClass(grandReste, true)}">${formatEUR(grandReste)}</td>
    </tr>` : '';

  el.innerHTML = `
    <h3 class="detail-title">Détail des dépenses</h3>
    <p class="detail-hint">
      Détail = <strong>Partie — Ensemble</strong> (onglet CONSO).
      Budget dédié depuis <strong>FORECAST AU 2 JUIN - VIRGINIE</strong>.
      Reste = Budget dédié − Consommé − Fléché, coloré vert (≥ 0) ou rouge (&lt; 0).
      ${isGlobal ? ' Cliquez sur un service pour déplier son détail.' : ''}
    </p>
    <div class="detail-table-wrap">
      <table class="detail-table">
        <thead><tr>
          <th>Détail</th><th>Service</th>
          <th class="num">Budget dédié</th><th class="num">Consommé</th>
          <th class="num">Fléché</th><th class="num">Reste à dépenser</th>
        </tr></thead>
        <tbody>${rows}${grandTotalRow}</tbody>
      </table>
    </div>`;

  // Bind accordion toggles
  el.querySelectorAll('.row-group-header').forEach(tr => {
    tr.onclick = () => {
      const key    = tr.dataset.key;
      const chevron = tr.querySelector('.group-chevron');
      const open   = chevron.classList.toggle('open');
      el.querySelectorAll(`[data-group="${key}"]`).forEach(r => {
        r.style.display = open ? '' : 'none';
      });
    };
  });
}

function renderServiceRows(s, expandable, forceOpen) {
  const key     = s.service.replace(/[^a-z0-9]/gi, '-');
  const isOpen  = !expandable || forceOpen;
  const chevronClass = isOpen ? 'group-chevron open' : 'group-chevron';
  const displayStyle = isOpen ? '' : 'style="display:none"';

  const header = expandable ? `
    <tr class="row-group-header" data-key="${key}">
      <td colspan="6">
        <span class="${chevronClass}">▶</span>
        ${esc(s.service)}
        <span class="group-count">${s.lignesDetail.length} ligne${s.lignesDetail.length !== 1 ? 's' : ''}</span>
      </td>
    </tr>` : '';

  const detailRows = s.lignesDetail.map((r, i) => `
    <tr class="row-detail" data-group="${key}" ${displayStyle}>
      <td class="detail-label-cell">${esc(r.detailLabel)}${r.sourceRows > 1 ? `<span class="src-count">×${r.sourceRows}</span>` : ''}</td>
      <td>${esc(r.service)}</td>
      <td class="num">${formatEUR(r.budgetDedie)}</td>
      <td class="num">${formatEUR(r.consomme)}</td>
      <td class="num">${formatEUR(r.fleche)}</td>
      <td class="${resteClass(r.resteADepenser)}">${formatEUR(r.resteADepenser)}</td>
    </tr>`).join('');

  const emptyRow = s.lignesDetail.length === 0 ? `
    <tr class="row-detail" data-group="${key}" ${displayStyle}>
      <td colspan="6" style="color:var(--muted);font-style:italic;font-size:13px">
        Aucune ligne pour ce service.
      </td>
    </tr>` : '';

  const subtotal = `
    <tr class="row-subtotal">
      <td>${expandable ? 'Total ' : 'TOTAL '}${esc(s.service)}</td><td></td>
      <td class="num">${formatEUR(s.budgetDedie)}</td>
      <td class="num">${formatEUR(s.consomme)}</td>
      <td class="num">${formatEUR(s.fleche)}</td>
      <td class="${resteClass(s.resteADepenser)}">${formatEUR(s.resteADepenser)}</td>
    </tr>`;

  return header + detailRows + emptyRow + subtotal;
}

// ── Footer ────────────────────────────────────────────────────────────────────
function renderFooter() {
  const st  = data.stats || {};
  const cc  = st.consoColumns  || {};
  const bc  = st.budgetColumns || {};
  const src = bc.budgetDedieSource === 'header' ? 'en-tête FORECAST' : 'repli colonne S';

  const items = [
    ['Source', data.source],
    ['Fichier mis à jour', data.fileUpdatedAt ? new Date(data.fileUpdatedAt).toLocaleString('fr-FR') : '—'],
    ['CONSO service', cc.service ?? '?'],
    ['BUDGET budget dédié', `${bc.budgetDedie ?? '?'} (${src})`],
    ['Cache', data.cacheUsed ? 'utilisé' : 'mis à jour'],
  ];

  document.getElementById('footer').innerHTML = items.map(([label, val]) =>
    `<span class="footer-item"><span class="footer-label">${label}</span>${esc(String(val))}</span>`
  ).join('');
}

// ── PDF export ─────────────────────────────────────────────────────────────────
async function exportPdf() {
  const btn = document.querySelector('.export-btn');
  btn.disabled = true;
  btn.textContent = 'Génération…';

  try {
    // Build PDF zone content
    const svcs    = currentServices();
    const isGlobal = !selectedService;
    const t       = currentTotals();

    const pdfSubtitle = document.getElementById('pdf-subtitle');
    pdfSubtitle.textContent = isGlobal
      ? `Global — ${new Date().toLocaleDateString('fr-FR')}`
      : `${selectedService} — ${new Date().toLocaleDateString('fr-FR')}`;

    // KPIs in PDF zone
    document.getElementById('pdf-kpis').innerHTML = `
      <div style="display:flex;gap:12px;margin-bottom:16px">
        ${[
          ['Budget dédié', t.budgetDedie],
          ['Consommé', t.consomme],
          ['Fléché', t.fleche],
          ['Reste à dépenser', t.resteADepenser],
        ].map(([l, v]) => `
          <div style="flex:1;border:1px solid #c8d8e4;border-radius:6px;padding:12px 14px">
            <div style="font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:.06em;color:#546e7a;margin-bottom:4px">${l}</div>
            <div style="font-size:18px;font-weight:700;color:${v < 0 ? '#c0392b' : '#0d1b2a'}">${formatEUR(v)}</div>
          </div>`).join('')}
      </div>`;

    // Progress in PDF zone
    if (t.avancement != null) {
      const pct = (Math.min(t.avancement, 1.5) / 1.5 * 100).toFixed(1);
      document.getElementById('pdf-progress').innerHTML = `
        <div style="margin-bottom:16px">
          <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:6px">
            <span style="font-weight:600">Avancement</span>
            <span style="font-weight:700;color:${t.avancement > 1 ? '#c0392b' : '#0d1b2a'}">${formatPct(t.avancement)}</span>
          </div>
          <div style="height:8px;background:#c8d8e4;border-radius:999px;overflow:hidden">
            <div style="height:100%;width:${pct}%;background:${t.avancement > 1 ? '#c0392b' : '#0077cc'};border-radius:999px"></div>
          </div>
        </div>`;
    }

    // Table in PDF zone (all open)
    const grandBudget  = svcs.reduce((a, s) => a + s.budgetDedie, 0);
    const grandConso   = svcs.reduce((a, s) => a + s.consomme, 0);
    const grandFleche  = svcs.reduce((a, s) => a + s.fleche, 0);
    const grandReste   = grandBudget - grandConso - grandFleche;

    const tableRows = svcs.flatMap(s => [
      `<tr style="background:#f5f0e8">
        <td colspan="6" style="padding:8px 12px;font-weight:600;font-size:13px">${esc(s.service)}</td>
       </tr>`,
      ...s.lignesDetail.map(r => `
        <tr>
          <td style="padding:6px 12px;font-size:12px;max-width:200px">${esc(r.detailLabel)}</td>
          <td style="padding:6px 12px;font-size:12px">${esc(r.service)}</td>
          <td style="padding:6px 12px;text-align:right;font-size:12px">${formatEUR(r.budgetDedie)}</td>
          <td style="padding:6px 12px;text-align:right;font-size:12px">${formatEUR(r.consomme)}</td>
          <td style="padding:6px 12px;text-align:right;font-size:12px">${formatEUR(r.fleche)}</td>
          <td style="padding:6px 12px;text-align:right;font-size:12px;color:${r.resteADepenser < 0 ? '#c0392b' : '#1a7a4a'}">${formatEUR(r.resteADepenser)}</td>
        </tr>`),
      `<tr style="background:#f5f0e8;border-top:1px solid #c8d8e4">
        <td colspan="2" style="padding:7px 12px;font-weight:600;font-size:12px">Total ${esc(s.service)}</td>
        <td style="padding:7px 12px;text-align:right;font-weight:600;font-size:12px">${formatEUR(s.budgetDedie)}</td>
        <td style="padding:7px 12px;text-align:right;font-weight:600;font-size:12px">${formatEUR(s.consomme)}</td>
        <td style="padding:7px 12px;text-align:right;font-weight:600;font-size:12px">${formatEUR(s.fleche)}</td>
        <td style="padding:7px 12px;text-align:right;font-weight:600;font-size:12px;color:${s.resteADepenser < 0 ? '#c0392b' : '#1a7a4a'}">${formatEUR(s.resteADepenser)}</td>
       </tr>`,
    ]);

    const grandTotalRow = isGlobal ? `
      <tr style="background:#002a43;color:#fff">
        <td colspan="2" style="padding:9px 12px;font-weight:700;font-size:13px;color:#fff">TOTAL GÉNÉRAL</td>
        <td style="padding:9px 12px;text-align:right;font-weight:700;font-size:13px;color:#fff">${formatEUR(grandBudget)}</td>
        <td style="padding:9px 12px;text-align:right;font-weight:700;font-size:13px;color:#fff">${formatEUR(grandConso)}</td>
        <td style="padding:9px 12px;text-align:right;font-weight:700;font-size:13px;color:#fff">${formatEUR(grandFleche)}</td>
        <td style="padding:9px 12px;text-align:right;font-weight:700;font-size:13px;color:${grandReste < 0 ? '#ff7c6e' : '#5dd99e'}">${formatEUR(grandReste)}</td>
      </tr>` : '';

    document.getElementById('pdf-table').innerHTML = `
      <table style="width:100%;border-collapse:collapse;font-family:sans-serif">
        <thead>
          <tr style="border-bottom:2px solid #002a43">
            <th style="padding:8px 12px;text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#546e7a">Détail</th>
            <th style="padding:8px 12px;text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#546e7a">Service</th>
            <th style="padding:8px 12px;text-align:right;font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#546e7a">Budget dédié</th>
            <th style="padding:8px 12px;text-align:right;font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#546e7a">Consommé</th>
            <th style="padding:8px 12px;text-align:right;font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#546e7a">Fléché</th>
            <th style="padding:8px 12px;text-align:right;font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#546e7a">Reste</th>
          </tr>
        </thead>
        <tbody>${tableRows.join('')}${grandTotalRow}</tbody>
      </table>`;

    const zone = document.getElementById('pdf-zone');
    zone.style.left = '0';
    zone.style.position = 'fixed';
    zone.style.zIndex = '-1';

    const canvas = await html2canvas(zone, { scale: 1.5, useCORS: true, logging: false });

    zone.style.left = '-9999px';
    zone.style.position = 'absolute';

    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageW  = pdf.internal.pageSize.getWidth();
    const pageH  = pdf.internal.pageSize.getHeight();
    const imgW   = pageW - 20;
    const imgH   = (canvas.height / canvas.width) * imgW;
    let y = 10;
    let remaining = imgH;

    while (remaining > 0) {
      const sliceH = Math.min(remaining, pageH - 20);
      const sx = 0;
      const sy = imgH - remaining;
      const srcH = (sliceH / imgH) * canvas.height;

      const sliceCanvas = document.createElement('canvas');
      sliceCanvas.width  = canvas.width;
      sliceCanvas.height = srcH;
      sliceCanvas.getContext('2d').drawImage(canvas, 0, (sy / imgH) * canvas.height, canvas.width, srcH, 0, 0, canvas.width, srcH);

      if (imgH - remaining > 0) pdf.addPage();
      pdf.addImage(sliceCanvas.toDataURL('image/jpeg', 0.92), 'JPEG', 10, 10, imgW, sliceH);
      remaining -= sliceH;
    }

    const fileName = `budget-audencia-${selectedService ? selectedService.replace(/\s+/g, '-') : 'global'}-${new Date().toISOString().slice(0, 10)}.pdf`;
    pdf.save(fileName);

  } catch (e) {
    alert('Erreur lors de la génération du PDF : ' + e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = '⬇ Exporter PDF';
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
