/**
 * SIMAS - Charts Module
 * Custom Canvas-based charts (no external libraries)
 */
const Charts = {
  colors: {
    blue: '#2563eb',
    cyan: '#0891b2',
    green: '#16a34a',
    yellow: '#d97706',
    orange: '#ea580c',
    red: '#dc2626',
    purple: '#7c3aed',
    muted: '#94a3b8',
    grid: 'rgba(15, 23, 42, 0.08)',
    text: '#64748b',
    heading: '#0f172a'
  },

  readTheme() {
    const styles = getComputedStyle(document.documentElement);
    this.colors.blue = styles.getPropertyValue('--chart-blue').trim() || this.colors.blue;
    this.colors.green = styles.getPropertyValue('--chart-green').trim() || this.colors.green;
    this.colors.yellow = styles.getPropertyValue('--chart-yellow').trim() || this.colors.yellow;
    this.colors.orange = styles.getPropertyValue('--chart-orange').trim() || this.colors.orange;
    this.colors.red = styles.getPropertyValue('--chart-red').trim() || this.colors.red;
    this.colors.purple = styles.getPropertyValue('--chart-purple').trim() || this.colors.purple;
    this.colors.text = styles.getPropertyValue('--text-secondary').trim() || this.colors.text;
    this.colors.heading = styles.getPropertyValue('--text-primary').trim() || this.colors.heading;
    this.colors.grid = styles.getPropertyValue('--chart-grid').trim() || this.colors.grid;
  },

  escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  },

  labelLines(label) {
    if (Array.isArray(label)) return label.map((line) => String(line ?? ''));
    return String(label ?? '').split('\n');
  },

  // Draw a bar chart
  drawBarChart(canvasId, labels, datasets, options = {}) {
    this.readTheme();
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.parentElement.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = (options.height || 250) * dpr;
    canvas.style.height = (options.height || 250) + 'px';
    ctx.scale(dpr, dpr);
    const w = rect.width;
    const h = options.height || 250;
    const maxLabelLines = Math.max(1, ...labels.map((label) => this.labelLines(label).length));
    const padding = {
      top: options.showValues ? 42 : 24,
      right: 20,
      bottom: Math.max(42, 24 + (maxLabelLines * 14)),
      left: 45
    };
    const chartW = w - padding.left - padding.right;
    const chartH = h - padding.top - padding.bottom;

    if (!labels.length || !datasets.length) {
      ctx.fillStyle = this.colors.text;
      ctx.font = '700 12px "Plus Jakarta Sans"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Tidak ada data', w / 2, h / 2);
      return;
    }

    // Find max value
    let maxVal = 0;
    datasets.forEach(ds => ds.data.forEach(v => { if (v > maxVal) maxVal = v; }));
    maxVal = Math.ceil(maxVal * (options.showValues ? 1.24 : 1.15));
    if (maxVal === 0) maxVal = 10;

    // Draw grid lines
    ctx.strokeStyle = this.colors.grid;
    ctx.lineWidth = 1;
    const gridLines = 5;
    for (let i = 0; i <= gridLines; i++) {
      const y = padding.top + (chartH / gridLines) * i;
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(w - padding.right, y);
      ctx.stroke();
      // Labels
      ctx.fillStyle = this.colors.text;
      ctx.font = '10px "Plus Jakarta Sans"';
      ctx.textAlign = 'right';
      const val = Math.round(maxVal - (maxVal / gridLines) * i);
      ctx.fillText(val, padding.left - 8, y + 4);
    }

    // Draw bars
    const groupWidth = chartW / labels.length;
    const barWidth = Math.min(groupWidth * 0.6 / datasets.length, 30);
    const totalBarWidth = barWidth * datasets.length;

    labels.forEach((label, i) => {
      const groupX = padding.left + groupWidth * i + (groupWidth - totalBarWidth) / 2;
      datasets.forEach((ds, j) => {
        const barH = (ds.data[i] / maxVal) * chartH;
        const x = groupX + barWidth * j;
        const y = padding.top + chartH - barH;

        // Draw bar with gradient
        const grad = ctx.createLinearGradient(x, y, x, padding.top + chartH);
        grad.addColorStop(0, ds.color || this.colors.blue);
        grad.addColorStop(1, (ds.color || this.colors.blue) + '40');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth - 2, barH, [3, 3, 0, 0]);
        ctx.fill();

        if (options.showValues && (ds.data[i] > 0 || options.showZeroValues)) {
          ctx.fillStyle = ds.data[i] > 0 ? (ds.color || this.colors.heading) : this.colors.muted;
          ctx.font = '800 10px "Plus Jakarta Sans"';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          const valueLabel = options.valueFormatter ? options.valueFormatter(ds.data[i], ds, i) : ds.data[i].toString();
          const labelY = ds.data[i] > 0 ? Math.max(padding.top + 10, y - 5) : padding.top + chartH - 4;
          ctx.fillText(valueLabel, x + ((barWidth - 2) / 2), labelY);
        }
      });

      // X-axis label
      ctx.fillStyle = this.colors.text;
      ctx.font = '700 10px "Plus Jakarta Sans"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const lines = this.labelLines(label);
      const centerX = padding.left + groupWidth * i + groupWidth / 2;
      const firstLineY = h - padding.bottom + 15;
      lines.forEach((line, lineIndex) => {
        ctx.fillText(line, centerX, firstLineY + (lineIndex * 13));
      });
    });

    // Legend
    if (datasets.length > 1) {
      let lx = padding.left;
      datasets.forEach(ds => {
        ctx.fillStyle = ds.color;
        ctx.beginPath();
        ctx.roundRect(lx, 4, 10, 10, 2);
        ctx.fill();
        ctx.fillStyle = this.colors.text;
        ctx.font = '10px "Plus Jakarta Sans"';
        ctx.textAlign = 'left';
        ctx.fillText(ds.label, lx + 14, 13);
        lx += ctx.measureText(ds.label).width + 30;
      });
    }
  },

  // Draw a donut chart
  drawDonutChart(canvasId, data, options = {}) {
    this.readTheme();
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const size = options.size || 200;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width = size + 'px';
    canvas.style.height = size + 'px';
    ctx.scale(dpr, dpr);

    const cx = size / 2;
    const cy = size / 2;
    const radius = size / 2 - 10;
    const innerRadius = radius * 0.6;
    const total = data.reduce((sum, d) => sum + d.value, 0);

    if (total === 0) {
      ctx.fillStyle = this.colors.muted;
      ctx.font = '12px "Plus Jakarta Sans"';
      ctx.textAlign = 'center';
      ctx.fillText('Tidak ada data', cx, cy);
      return;
    }

    let startAngle = -Math.PI / 2;
    data.forEach(d => {
      const sliceAngle = (d.value / total) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, startAngle, startAngle + sliceAngle);
      ctx.arc(cx, cy, innerRadius, startAngle + sliceAngle, startAngle, true);
      ctx.closePath();
      ctx.fillStyle = d.color;
      ctx.fill();
      startAngle += sliceAngle;
    });

    // Center text
    const centerValue = options.centerValue ?? total;
    const centerLabel = options.centerLabel || 'Total Surat';
    ctx.fillStyle = this.colors.heading;
    ctx.font = 'bold 22px "Plus Jakarta Sans"';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(centerValue.toString(), cx, cy - 6);
    ctx.fillStyle = this.colors.text;
    ctx.font = '10px "Plus Jakarta Sans"';
    ctx.fillText(centerLabel, cx, cy + 12);
  },

  // Draw horizontal bar chart for workload
  drawWorkloadChart(containerId, data) {
    this.readTheme();
    const container = document.getElementById(containerId);
    if (!container) return;
    const maxVal = Math.max(...data.map(d => d.total), 1);
    container.innerHTML = data.slice(0, 8).map(d => `
      <div class="workload-item">
        <span class="workload-name" title="${this.escapeHtml(d.nama)}">${this.escapeHtml(d.nama.split(' ')[0])}</span>
        <div class="workload-bar">
          <div class="workload-fill" style="width:${(d.total / maxVal) * 100}%"></div>
        </div>
        <span class="workload-count">${d.total}</span>
      </div>
    `).join('');
  }
};
