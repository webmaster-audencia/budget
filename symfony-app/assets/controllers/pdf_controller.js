import { Controller } from '@hotwired/stimulus';

// Depends on html2canvas and jsPDF loaded in the page as globals
export default class extends Controller {
  static targets = ['zone', 'subtitle', 'kpis', 'progress', 'table'];
  static outlets = ['budget'];

  #fmtEUR = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
  #fmtPct = new Intl.NumberFormat('fr-FR', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });

  formatEUR(v) { return this.#fmtEUR.format(Math.ceil(v)); }
  formatPct(v) { return v == null ? '—' : this.#fmtPct.format(v); }
  esc(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  async export(event) {
    const btn = event.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Génération…';

    try {
      const budgetCtrl = this.hasBudgetOutlet ? this.budgetOutlet : null;
      const data  = budgetCtrl?.data;
      const selectedService = budgetCtrl?.selectedService ?? null;
      if (!data) throw new Error('Données budget non disponibles.');

      const t       = selectedService ? (data.services.find(s => s.service === selectedService) || data.global) : data.global;
      const svcs    = selectedService ? (data.services.find(s => s.service === selectedService) ? [data.services.find(s => s.service === selectedService)] : []) : data.services;
      const isGlobal = !selectedService;

      this.subtitleTarget.textContent = isGlobal
        ? `Global — ${new Date().toLocaleDateString('fr-FR')}`
        : `${selectedService} — ${new Date().toLocaleDateString('fr-FR')}`;

      this.kpisTarget.innerHTML = `
        <div style="display:flex;gap:12px;margin-bottom:16px">
          ${[['Budget dédié', t.budgetDedie], ['Consommé', t.consomme], ['Fléché', t.fleche], ['Reste à dépenser', t.resteADepenser]]
            .map(([l, v]) => `
              <div style="flex:1;border:1px solid #c8d8e4;border-radius:6px;padding:12px 14px">
                <div style="font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:.06em;color:#546e7a;margin-bottom:4px">${l}</div>
                <div style="font-size:18px;font-weight:700;color:${v < 0 ? '#c0392b' : '#0d1b2a'}">${this.formatEUR(v)}</div>
              </div>`).join('')}
        </div>`;

      if (t.avancement != null) {
        const pct = (Math.min(t.avancement, 1.5) / 1.5 * 100).toFixed(1);
        this.progressTarget.innerHTML = `
          <div style="margin-bottom:16px">
            <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:6px">
              <span style="font-weight:600">Avancement</span>
              <span style="font-weight:700;color:${t.avancement > 1 ? '#c0392b' : '#0d1b2a'}">${this.formatPct(t.avancement)}</span>
            </div>
            <div style="height:8px;background:#c8d8e4;border-radius:999px;overflow:hidden">
              <div style="height:100%;width:${pct}%;background:${t.avancement > 1 ? '#c0392b' : '#0077cc'};border-radius:999px"></div>
            </div>
          </div>`;
      }

      const grandBudget = svcs.reduce((a, s) => a + s.budgetDedie, 0);
      const grandConso  = svcs.reduce((a, s) => a + s.consomme, 0);
      const grandFleche = svcs.reduce((a, s) => a + s.fleche, 0);
      const grandReste  = grandBudget - grandConso - grandFleche;

      const tableRows = svcs.flatMap(s => [
        `<tr style="background:#f5f0e8"><td colspan="6" style="padding:8px 12px;font-weight:600;font-size:13px">${this.esc(s.service)}</td></tr>`,
        ...s.lignesDetail.map(r => `
          <tr>
            <td style="padding:6px 12px;font-size:12px;max-width:200px">${this.esc(r.detailLabel)}</td>
            <td style="padding:6px 12px;font-size:12px">${this.esc(r.service)}</td>
            <td style="padding:6px 12px;text-align:right;font-size:12px">${this.formatEUR(r.budgetDedie)}</td>
            <td style="padding:6px 12px;text-align:right;font-size:12px">${this.formatEUR(r.consomme)}</td>
            <td style="padding:6px 12px;text-align:right;font-size:12px">${this.formatEUR(r.fleche)}</td>
            <td style="padding:6px 12px;text-align:right;font-size:12px;color:${r.resteADepenser < 0 ? '#c0392b' : '#1a7a4a'}">${this.formatEUR(r.resteADepenser)}</td>
          </tr>`),
        `<tr style="background:#f5f0e8;border-top:1px solid #c8d8e4">
          <td colspan="2" style="padding:7px 12px;font-weight:600;font-size:12px">Total ${this.esc(s.service)}</td>
          <td style="padding:7px 12px;text-align:right;font-weight:600;font-size:12px">${this.formatEUR(s.budgetDedie)}</td>
          <td style="padding:7px 12px;text-align:right;font-weight:600;font-size:12px">${this.formatEUR(s.consomme)}</td>
          <td style="padding:7px 12px;text-align:right;font-weight:600;font-size:12px">${this.formatEUR(s.fleche)}</td>
          <td style="padding:7px 12px;text-align:right;font-weight:600;font-size:12px;color:${s.resteADepenser < 0 ? '#c0392b' : '#1a7a4a'}">${this.formatEUR(s.resteADepenser)}</td>
        </tr>`,
      ]);

      const grandTotalRow = isGlobal ? `
        <tr style="background:#002a43;color:#fff">
          <td colspan="2" style="padding:9px 12px;font-weight:700;font-size:13px;color:#fff">TOTAL GÉNÉRAL</td>
          <td style="padding:9px 12px;text-align:right;font-weight:700;color:#fff">${this.formatEUR(grandBudget)}</td>
          <td style="padding:9px 12px;text-align:right;font-weight:700;color:#fff">${this.formatEUR(grandConso)}</td>
          <td style="padding:9px 12px;text-align:right;font-weight:700;color:#fff">${this.formatEUR(grandFleche)}</td>
          <td style="padding:9px 12px;text-align:right;font-weight:700;color:${grandReste < 0 ? '#ff7c6e' : '#5dd99e'}">${this.formatEUR(grandReste)}</td>
        </tr>` : '';

      this.tableTarget.innerHTML = `
        <table style="width:100%;border-collapse:collapse;font-family:sans-serif">
          <thead><tr style="border-bottom:2px solid #002a43">
            ${['Détail', 'Service', 'Budget dédié', 'Consommé', 'Fléché', 'Reste']
              .map((h, i) => `<th style="padding:8px 12px;text-align:${i > 1 ? 'right' : 'left'};font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#546e7a">${h}</th>`)
              .join('')}
          </tr></thead>
          <tbody>${tableRows.join('')}${grandTotalRow}</tbody>
        </table>`;

      const zone = this.zoneTarget;
      zone.style.left = '0';
      zone.style.position = 'fixed';
      zone.style.zIndex = '-1';

      const canvas = await html2canvas(zone, { scale: 1.5, useCORS: true, logging: false });

      zone.style.left = '-9999px';
      zone.style.position = 'absolute';

      const { jsPDF } = window.jspdf;
      const pdf  = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const imgW  = pageW - 20;
      const imgH  = (canvas.height / canvas.width) * imgW;
      let remaining = imgH;
      let first = true;

      while (remaining > 0) {
        const sliceH = Math.min(remaining, pageH - 20);
        const srcH   = (sliceH / imgH) * canvas.height;
        const srcY   = (imgH - remaining) / imgH * canvas.height;

        const sc = document.createElement('canvas');
        sc.width  = canvas.width;
        sc.height = srcH;
        sc.getContext('2d').drawImage(canvas, 0, srcY, canvas.width, srcH, 0, 0, canvas.width, srcH);

        if (!first) pdf.addPage();
        pdf.addImage(sc.toDataURL('image/jpeg', 0.92), 'JPEG', 10, 10, imgW, sliceH);
        remaining -= sliceH;
        first = false;
      }

      const name = `budget-audencia-${selectedService ? selectedService.replace(/\s+/g, '-') : 'global'}-${new Date().toISOString().slice(0, 10)}.pdf`;
      pdf.save(name);

    } catch (e) {
      alert('Erreur lors de la génération du PDF : ' + e.message);
    } finally {
      btn.disabled = false;
      btn.textContent = '⬇ Exporter PDF';
    }
  }
}
