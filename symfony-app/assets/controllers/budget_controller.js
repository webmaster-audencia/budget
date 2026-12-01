import { Controller } from '@hotwired/stimulus';

export default class extends Controller {
  static targets = ['loading', 'error', 'errorMessage', 'dashboard',
    'filters', 'warningsBlock', 'warningsList', 'kpiGrid', 'progressSection',
    'commentTextarea', 'detailSection', 'footer', 'headerDate'];

  data = null;
  selectedService = null;

  connect() {
    if (this.hasHeaderDateTarget) {
      this.headerDateTarget.textContent = new Date().toLocaleDateString('fr-FR', {
        weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
      });
    }
    this.loadData();
  }

  async loadData() {
    try {
      const res = await fetch('/api/budget');
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `HTTP ${res.status}`);
      }
      this.data = await res.json();
      this.renderAll();
    } catch (e) {
      this.loadingTarget.style.display = 'none';
      this.errorTarget.style.display = 'flex';
      this.errorMessageTarget.textContent = `Erreur : ${e.message}`;
    }
  }

  renderAll() {
    this.loadingTarget.style.display = 'none';
    this.dashboardTarget.style.display = '';
    this.renderFilters();
    this.renderWarnings();
    this.renderKpis();
    this.renderProgress();
    this.renderDetailSection();
    this.renderFooter();
    this.restoreComment();
  }

  currentTotals() {
    if (!this.selectedService) return this.data.global;
    return this.data.services.find(s => s.service === this.selectedService) || this.data.global;
  }

  currentServices() {
    if (!this.selectedService) return this.data.services;
    const s = this.data.services.find(sv => sv.service === this.selectedService);
    return s ? [s] : [];
  }

  renderFilters() {
    const el = this.filtersTarget;
    const btn = (label, svc) => {
      const b = document.createElement('button');
      b.className = 'filter-btn' + (svc === this.selectedService ? ' active' : '');
      b.textContent = label;
      b.addEventListener('click', () => { this.selectedService = svc; this.renderAll(); });
      return b;
    };
    el.innerHTML = '';
    el.appendChild(btn('Global', null));
    this.data.services.forEach(s => el.appendChild(btn(s.service, s.service)));

    const exportBtn = document.createElement('button');
    exportBtn.className = 'filter-btn export-btn';
    exportBtn.textContent = '⬇ Exporter PDF';
    exportBtn.dataset.action = 'click->pdf#export';
    el.appendChild(exportBtn);
  }

  renderWarnings() {
    const block = this.warningsBlockTarget;
    const list  = this.warningsListTarget;
    if (!this.data.warnings || this.data.warnings.length === 0) {
      block.style.display = 'none';
      return;
    }
    block.style.display = '';
    list.innerHTML = this.data.warnings.map(w => `<li>${this.esc(w)}</li>`).join('');
  }

  renderKpis() {
    const t = this.currentTotals();
    this.kpiGridTarget.innerHTML = [
      { label: 'Budget dédié',     value: t.budgetDedie,    over: false },
      { label: 'Consommé',         value: t.consomme,       over: false },
      { label: 'Fléché',           value: t.fleche,         over: false },
      { label: 'Reste à dépenser', value: t.resteADepenser, over: t.isOverBudget },
    ].map(({ label, value, over }) => `
      <div class="kpi-card${over ? ' over-budget' : ''}">
        <div class="kpi-label">${label}</div>
        <div class="kpi-value${over ? ' negative' : ''}">${this.formatEUR(value)}</div>
      </div>`).join('');
  }

  renderProgress() {
    const t  = this.currentTotals();
    const el = this.progressSectionTarget;
    if (t.avancement == null) {
      el.innerHTML = `<div class="progress-label"><span class="progress-title">Avancement</span></div>
        <div class="progress-na">Non calculable (budget dédié = 0)</div>`;
      return;
    }
    const pct  = Math.min(t.avancement, 1.5);
    const over = t.avancement > 1;
    const w    = Math.min(pct / 1.5 * 100, 100).toFixed(1);
    el.innerHTML = `
      <div class="progress-label">
        <span class="progress-title">Avancement (Consommé + Fléché / Budget dédié)</span>
        <span class="progress-pct${over ? ' over' : ''}">${this.formatPct(t.avancement)}</span>
      </div>
      <div class="progress-bar-bg">
        <div class="progress-bar-fill${over ? ' over' : ''}" style="width:${w}%"></div>
      </div>`;
  }

  commentKey() {
    return 'budget-comment-' + (this.selectedService || 'global');
  }

  restoreComment() {
    const ta = this.commentTextareaTarget;
    try { ta.value = sessionStorage.getItem(this.commentKey()) || ''; } catch {}
    ta.oninput = () => {
      try { sessionStorage.setItem(this.commentKey(), ta.value); } catch {}
    };
  }

  renderDetailSection(forceOpen = false) {
    const el      = this.detailSectionTarget;
    const svcs    = this.currentServices();
    const isGlobal = !this.selectedService;

    if (svcs.length === 0) {
      el.innerHTML = `<div class="detail-section"><h3 class="detail-title">Détail des dépenses</h3>
        <p style="color:var(--muted);font-size:13px">Aucune donnée pour cette sélection.</p></div>`;
      return;
    }

    const rows = svcs.map(s => this.renderServiceRows(s, isGlobal, forceOpen)).join('');
    const grandBudget = svcs.reduce((a, s) => a + s.budgetDedie, 0);
    const grandConso  = svcs.reduce((a, s) => a + s.consomme, 0);
    const grandFleche = svcs.reduce((a, s) => a + s.fleche, 0);
    const grandReste  = grandBudget - grandConso - grandFleche;
    const grandTotalRow = isGlobal ? `
      <tr class="row-grand-total">
        <td>TOTAL GÉNÉRAL</td><td></td>
        <td class="num">${this.formatEUR(grandBudget)}</td>
        <td class="num">${this.formatEUR(grandConso)}</td>
        <td class="num">${this.formatEUR(grandFleche)}</td>
        <td class="${this.resteClass(grandReste, true)}">${this.formatEUR(grandReste)}</td>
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

  renderServiceRows(s, expandable, forceOpen) {
    const key    = s.service.replace(/[^a-z0-9]/gi, '-');
    const isOpen = !expandable || forceOpen;
    const chevronClass  = isOpen ? 'group-chevron open' : 'group-chevron';
    const displayStyle  = isOpen ? '' : 'style="display:none"';

    const header = expandable ? `
      <tr class="row-group-header" data-key="${key}">
        <td colspan="6">
          <span class="${chevronClass}">▶</span>
          ${this.esc(s.service)}
          <span class="group-count">${s.lignesDetail.length} ligne${s.lignesDetail.length !== 1 ? 's' : ''}</span>
        </td>
      </tr>` : '';

    const detailRows = s.lignesDetail.map(r => `
      <tr class="row-detail" data-group="${key}" ${displayStyle}>
        <td class="detail-label-cell">${this.esc(r.detailLabel)}${r.sourceRows > 1 ? `<span class="src-count">×${r.sourceRows}</span>` : ''}</td>
        <td>${this.esc(r.service)}</td>
        <td class="num">${this.formatEUR(r.budgetDedie)}</td>
        <td class="num">${this.formatEUR(r.consomme)}</td>
        <td class="num">${this.formatEUR(r.fleche)}</td>
        <td class="${this.resteClass(r.resteADepenser)}">${this.formatEUR(r.resteADepenser)}</td>
      </tr>`).join('');

    const emptyRow = s.lignesDetail.length === 0 ? `
      <tr class="row-detail" data-group="${key}" ${displayStyle}>
        <td colspan="6" style="color:var(--muted);font-style:italic;font-size:13px">Aucune ligne pour ce service.</td>
      </tr>` : '';

    const subtotal = `
      <tr class="row-subtotal">
        <td>${expandable ? 'Total ' : 'TOTAL '}${this.esc(s.service)}</td><td></td>
        <td class="num">${this.formatEUR(s.budgetDedie)}</td>
        <td class="num">${this.formatEUR(s.consomme)}</td>
        <td class="num">${this.formatEUR(s.fleche)}</td>
        <td class="${this.resteClass(s.resteADepenser)}">${this.formatEUR(s.resteADepenser)}</td>
      </tr>`;

    return header + detailRows + emptyRow + subtotal;
  }

  renderFooter() {
    const st  = this.data.stats || {};
    const cc  = st.consoColumns  || {};
    const bc  = st.budgetColumns || {};
    const src = bc.budgetDedieSource === 'header' ? 'en-tête FORECAST' : 'repli colonne S';
    const meta = this.data.meta || {};

    const items = [
      ['Source', meta.source || '—'],
      ['Fichier mis à jour', meta.fileUpdatedAt ? new Date(meta.fileUpdatedAt).toLocaleString('fr-FR') : '—'],
      ['CONSO service', cc.service ?? '?'],
      ['BUDGET budget dédié', `${bc.budgetDedie ?? '?'} (${src})`],
      ['Cache', this.data.cached ? 'utilisé' : 'mis à jour'],
    ];

    this.footerTarget.innerHTML = items.map(([label, val]) =>
      `<span class="footer-item"><span class="footer-label">${label}</span>${this.esc(String(val))}</span>`
    ).join('');
  }

  // ── Utilities ──────────────────────────────────────────────────────────────
  #fmtEUR = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
  #fmtPct = new Intl.NumberFormat('fr-FR', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });

  formatEUR(v) { return this.#fmtEUR.format(Math.ceil(v)); }
  formatPct(v) { return v == null ? '—' : this.#fmtPct.format(v); }
  resteClass(v, grand = false) {
    if (grand) return v < 0 ? 'num gt-negative' : 'num gt-positive';
    return v < 0 ? 'num reste-negative' : 'num reste-positive';
  }
  esc(str) {
    return String(str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
}
