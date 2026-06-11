/* ============================================================
   FinOS — Personal Finance OS
   charts.js
   Chart rendering via Chart.js — Analytics page
   All charts are responsive, AMOLED-themed, touch-friendly
   ============================================================ */

'use strict';

/* ──────────────────────────────────────────
   CHART REGISTRY
   Track instances to destroy before re-render
────────────────────────────────────────── */
const _chartRegistry = {};

function destroyChart(id) {
  if (_chartRegistry[id]) {
    _chartRegistry[id].destroy();
    delete _chartRegistry[id];
  }
}

function registerChart(id, instance) {
  _chartRegistry[id] = instance;
}

/* ──────────────────────────────────────────
   DESIGN TOKENS
   Match the AMOLED glassmorphism theme
────────────────────────────────────────── */
const THEME = {
  bg:           'transparent',
  gridColor:    'rgba(255,255,255,0.06)',
  tickColor:    'rgba(255,255,255,0.35)',
  tooltipBg:    'rgba(18,18,18,0.95)',
  tooltipBorder:'rgba(255,255,255,0.08)',
  fontFamily:   "'Inter', 'SF Pro Display', system-ui, sans-serif",
  fontSize:     11,

  // Palette — distinct, vibrant on AMOLED
  palette: [
    '#7C6EF5',  // violet
    '#34D399',  // emerald
    '#FBBF24',  // amber
    '#60A5FA',  // blue
    '#FB923C',  // orange
    '#F472B6',  // pink
    '#94A3B8',  // slate
    '#2DD4BF',  // teal
    '#E879F9',  // fuchsia
    '#A3E635',  // lime
  ],

  expense: '#F87171',
  savings: '#34D399',
  invest:  '#7C6EF5',
  income:  '#60A5FA',
};

/* ──────────────────────────────────────────
   CHART.JS GLOBAL DEFAULTS
────────────────────────────────────────── */
function applyGlobalDefaults() {
  if (!window.Chart) return;
  Chart.defaults.font.family    = THEME.fontFamily;
  Chart.defaults.font.size      = THEME.fontSize;
  Chart.defaults.color          = THEME.tickColor;
  Chart.defaults.plugins.legend.display = false;
  Chart.defaults.plugins.tooltip.backgroundColor = THEME.tooltipBg;
  Chart.defaults.plugins.tooltip.borderColor     = THEME.tooltipBorder;
  Chart.defaults.plugins.tooltip.borderWidth     = 1;
  Chart.defaults.plugins.tooltip.padding         = 10;
  Chart.defaults.plugins.tooltip.cornerRadius    = 8;
  Chart.defaults.plugins.tooltip.titleFont       = { size: 12, weight: '600' };
  Chart.defaults.plugins.tooltip.bodyFont        = { size: 12 };
  Chart.defaults.animation.duration              = 500;
  Chart.defaults.animation.easing               = 'easeOutQuart';
}

/* ──────────────────────────────────────────
   HELPERS
────────────────────────────────────────── */
function shortMonth(monthKey) {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'short' });
}

function gradientLine(ctx, chartArea, color) {
  if (!chartArea) return color;
  const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
  gradient.addColorStop(0, color + 'CC');
  gradient.addColorStop(1, color + '11');
  return gradient;
}

function formatCurrencyShort(n) {
  const num = Number(n) || 0;
  if (num >= 1_00_00_000) return `₹${(num / 1_00_00_000).toFixed(1)}Cr`;
  if (num >= 1_00_000)    return `₹${(num / 1_00_000).toFixed(1)}L`;
  if (num >= 1_000)       return `₹${(num / 1_000).toFixed(0)}K`;
  return `₹${num}`;
}

/* ──────────────────────────────────────────
   CHART 1: MONTHLY EXPENSE TREND (Line)
────────────────────────────────────────── */
function renderExpenseTrend(months) {
  const id     = 'chart-expense-trend';
  const canvas = document.getElementById(id);
  if (!canvas) return;

  destroyChart(id);

  const data   = FinOS.Expenses.trendData(months);
  const labels = data.map(d => shortMonth(d.month));
  const values = data.map(d => d.total);

  const chart = new Chart(canvas, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label:           'Expenses',
        data:            values,
        borderColor:     THEME.expense,
        borderWidth:     2,
        pointRadius:     4,
        pointHoverRadius:6,
        pointBackgroundColor: THEME.expense,
        pointBorderColor:     'transparent',
        fill:            true,
        backgroundColor: function(ctx) {
          const chart = ctx.chart;
          const { ctx: c, chartArea } = chart;
          if (!chartArea) return THEME.expense + '22';
          return gradientLine(c, chartArea, THEME.expense);
        },
        tension: 0.4,
      }],
    },
    options: {
      responsive:          true,
      maintainAspectRatio: true,
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: {
          grid:  { color: THEME.gridColor, drawBorder: false },
          ticks: { color: THEME.tickColor, maxRotation: 0 },
        },
        y: {
          grid:    { color: THEME.gridColor, drawBorder: false },
          ticks: {
            color:    THEME.tickColor,
            callback: v => formatCurrencyShort(v),
          },
          beginAtZero: true,
        },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: ctx => ` ${FinOS.Fmt.currency(ctx.parsed.y)}`,
          },
        },
      },
    },
  });

  registerChart(id, chart);
}

/* ──────────────────────────────────────────
   CHART 2: CATEGORY BREAKDOWN (Doughnut)
────────────────────────────────────────── */
function renderCategoryBreakdown(months) {
  const id     = 'chart-category';
  const canvas = document.getElementById(id);
  if (!canvas) return;

  destroyChart(id);

  // Aggregate across N months
  const combined = {};
  const now = new Date();
  for (let i = months - 1; i >= 0; i--) {
    const dt  = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    const bd  = FinOS.Expenses.categoryBreakdown(key);
    Object.entries(bd).forEach(([cat, val]) => {
      combined[cat] = (combined[cat] || 0) + val;
    });
  }

  const entries = Object.entries(combined).sort((a, b) => b[1] - a[1]);
  const labels  = entries.map(([c]) => c);
  const values  = entries.map(([, v]) => v);
  const colors  = labels.map((_, i) => THEME.palette[i % THEME.palette.length]);
  const total   = values.reduce((s, v) => s + v, 0);

  const chart = new Chart(canvas, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{
        data:            values,
        backgroundColor: colors,
        borderColor:     'transparent',
        borderWidth:     0,
        hoverOffset:     8,
      }],
    },
    options: {
      responsive:          true,
      maintainAspectRatio: true,
      cutout:              '68%',
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: ctx => {
              const pct = total > 0 ? ((ctx.parsed / total) * 100).toFixed(1) : 0;
              return ` ${FinOS.Fmt.currency(ctx.parsed)} (${pct}%)`;
            },
          },
        },
      },
    },
  });

  registerChart(id, chart);

  // Custom legend
  const legend = document.getElementById('category-legend');
  if (legend) {
    legend.innerHTML = entries.map(([cat, val], i) => {
      const pct   = total > 0 ? ((val / total) * 100).toFixed(1) : 0;
      const color = THEME.palette[i % THEME.palette.length];
      return `
        <span class="chart-legend-item">
          <span class="chart-legend-dot" style="background:${color}"></span>
          <span class="chart-legend-label">${escHtml(cat)}</span>
          <span class="chart-legend-val">${pct}%</span>
        </span>`;
    }).join('');
  }
}

/* ──────────────────────────────────────────
   CHART 3: INVESTMENT ALLOCATION (Doughnut)
────────────────────────────────────────── */
function renderInvestmentAllocation() {
  const id     = 'chart-investment-alloc';
  const canvas = document.getElementById(id);
  if (!canvas) return;

  destroyChart(id);

  const alloc  = FinOS.Investments.allocationByCategory();
  const entries = Object.entries(alloc).sort((a, b) => b[1] - a[1]);
  const labels  = entries.map(([c]) => c);
  const values  = entries.map(([, v]) => v);
  const colors  = {
    'Mutual Fund': '#7C6EF5',
    'Stocks':      '#34D399',
    'Gold':        '#FBBF24',
    'FD':          '#60A5FA',
    'PPF':         '#FB923C',
    'EPF':         '#F472B6',
    'Cash':        '#94A3B8',
  };
  const bgColors = labels.map(l => colors[l] || THEME.palette[0]);
  const total    = values.reduce((s, v) => s + v, 0);

  if (total === 0) {
    canvas.parentElement.innerHTML = `
      <div class="empty-state" style="padding:24px 0">
        <span class="empty-icon">📊</span>
        <p>No investment data yet.</p>
      </div>`;
    return;
  }

  const chart = new Chart(canvas, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{
        data:            values,
        backgroundColor: bgColors,
        borderColor:     'transparent',
        borderWidth:     0,
        hoverOffset:     8,
      }],
    },
    options: {
      responsive:          true,
      maintainAspectRatio: true,
      cutout:              '68%',
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: ctx => {
              const pct = total > 0 ? ((ctx.parsed / total) * 100).toFixed(1) : 0;
              return ` ${FinOS.Fmt.currency(ctx.parsed)} (${pct}%)`;
            },
          },
        },
      },
    },
  });

  registerChart(id, chart);

  // Custom legend
  const legend = document.getElementById('investment-alloc-legend');
  if (legend) {
    legend.innerHTML = entries.map(([cat, val]) => {
      const pct   = total > 0 ? ((val / total) * 100).toFixed(1) : 0;
      const color = colors[cat] || THEME.palette[0];
      return `
        <span class="chart-legend-item">
          <span class="chart-legend-dot" style="background:${color}"></span>
          <span class="chart-legend-label">${escHtml(cat)}</span>
          <span class="chart-legend-val">${pct}%</span>
        </span>`;
    }).join('');
  }
}

/* ──────────────────────────────────────────
   CHART 4: GOAL PROGRESS (custom HTML bars)
   No canvas needed — pure DOM
────────────────────────────────────────── */
function renderGoalProgressBars() {
  const container = document.getElementById('goals-progress-bars');
  if (!container) return;

  const goals = FinOS.Goals.getActive();

  if (!goals.length) {
    container.innerHTML = `
      <div class="empty-state" style="padding:24px 0">
        <span class="empty-icon">🎯</span>
        <p>No active goals.</p>
      </div>`;
    return;
  }

  container.innerHTML = goals.map((g, i) => {
    const stats = FinOS.Goals.stats(g);
    const color = THEME.palette[i % THEME.palette.length];
    return `
      <div class="goal-progress-item">
        <div class="gpi-header">
          <span class="gpi-name">${escHtml(g.name)}</span>
          <span class="gpi-pct" style="color:${color}">${stats.percent}%</span>
        </div>
        <div class="goal-progress-bar" style="margin:6px 0 4px">
          <div class="goal-progress-fill" style="width:${stats.percent}%;background:${color}"></div>
        </div>
        <div class="gpi-footer">
          <span class="gpi-sub">${FinOS.Fmt.currency(g.current, true)} saved</span>
          <span class="gpi-sub">${FinOS.Fmt.currency(g.target, true)} target</span>
        </div>
      </div>`;
  }).join('');
}

/* ──────────────────────────────────────────
   CHART 5: SAVINGS TREND (Bar)
────────────────────────────────────────── */
function renderSavingsTrend(months) {
  const id     = 'chart-savings-trend';
  const canvas = document.getElementById(id);
  if (!canvas) return;

  destroyChart(id);

  const data   = FinOS.MonthSnapshot.savingsTrend(months);
  const labels = data.map(d => shortMonth(d.month));
  const values = data.map(d => d.savings);

  // Color bars: positive = green, zero = muted
  const barColors = values.map(v =>
    v > 0 ? THEME.savings + 'CC' : THEME.gridColor
  );

  const chart = new Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label:           'Savings',
        data:            values,
        backgroundColor: barColors,
        borderColor:     'transparent',
        borderWidth:     0,
        borderRadius:    6,
        borderSkipped:   false,
      }],
    },
    options: {
      responsive:          true,
      maintainAspectRatio: true,
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: {
          grid:  { display: false },
          ticks: { color: THEME.tickColor },
        },
        y: {
          grid:  { color: THEME.gridColor, drawBorder: false },
          ticks: {
            color:    THEME.tickColor,
            callback: v => formatCurrencyShort(v),
          },
          beginAtZero: true,
        },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: ctx => ` Saved: ${FinOS.Fmt.currency(ctx.parsed.y)}`,
          },
        },
      },
    },
  });

  registerChart(id, chart);
}

/* ──────────────────────────────────────────
   RENDER ALL — called by app.js renderAnalytics()
────────────────────────────────────────── */
function renderAll(months = 6) {
  if (!window.Chart) {
    console.warn('[FinOS] Chart.js not loaded');
    return;
  }

  applyGlobalDefaults();

  renderExpenseTrend(months);
  renderCategoryBreakdown(months);
  renderInvestmentAllocation();
  renderGoalProgressBars();
  renderSavingsTrend(months);
}

/* ──────────────────────────────────────────
   UTILITY — copied locally to avoid dep on app.js order
────────────────────────────────────────── */
function escHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/* ──────────────────────────────────────────
   PUBLIC API
────────────────────────────────────────── */
window.FinCharts = {
  renderAll,
  renderExpenseTrend,
  renderCategoryBreakdown,
  renderInvestmentAllocation,
  renderGoalProgressBars,
  renderSavingsTrend,
  destroyChart,
};
