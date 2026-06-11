/* ============================================================
   FinOS — Personal Finance OS
   export.js
   Export / Import helpers: JSON download, file validation,
   structured formatting, import preview
   ============================================================ */

'use strict';

/* ──────────────────────────────────────────
   DOWNLOAD HELPERS
────────────────────────────────────────── */

/**
 * Trigger a JSON file download in the browser.
 * @param {object} data   — plain JS object to serialize
 * @param {string} name   — filename without extension
 */
function downloadJSON(data, name) {
  const json     = JSON.stringify(data, null, 2);
  const blob     = new Blob([json], { type: 'application/json' });
  const url      = URL.createObjectURL(blob);
  const a        = document.createElement('a');
  const ts       = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  a.href         = url;
  a.download     = `${name}-${ts}.json`;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    document.body.removeChild(a);
  }, 300);
}

/**
 * Trigger a CSV file download.
 * @param {string} csv    — CSV string
 * @param {string} name   — filename without extension
 */
function downloadCSV(csv, name) {
  const bom  = '\uFEFF'; // UTF-8 BOM for Excel compatibility
  const blob = new Blob([bom + csv], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  const ts   = new Date().toISOString().slice(0, 10);
  a.href         = url;
  a.download     = `${name}-${ts}.csv`;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    document.body.removeChild(a);
  }, 300);
}

/* ──────────────────────────────────────────
   CSV CONVERTERS
────────────────────────────────────────── */

/**
 * Convert expenses array to CSV string.
 * Columns: Date, Month, Person, Category, Amount, Description
 */
function expensesToCSV(expenses) {
  const header = ['Date', 'Month', 'Person', 'Category', 'Amount (₹)', 'Description'];
  const rows   = expenses.map(e => [
    e.date        || '',
    e.month       || '',
    e.person      || '',
    e.category    || '',
    e.amount      || 0,
    `"${(e.description || '').replace(/"/g, '""')}"`,
  ]);
  return [header.join(','), ...rows.map(r => r.join(','))].join('\r\n');
}

/**
 * Convert investments array to CSV string.
 */
function investmentsToCSV(investments) {
  const header = ['Name', 'Category', 'Monthly Contribution (₹)', 'Total Invested (₹)', 'Current Value (₹)', 'Returns (₹)', 'Returns (%)', 'Notes'];
  const rows   = investments.map(i => {
    const returns = (i.currentValue || 0) - (i.totalInvested || 0);
    const pct     = i.totalInvested > 0
      ? (((i.currentValue - i.totalInvested) / i.totalInvested) * 100).toFixed(2)
      : '0.00';
    return [
      `"${(i.name || '').replace(/"/g, '""')}"`,
      i.category        || '',
      i.monthlyContrib  || 0,
      i.totalInvested   || 0,
      i.currentValue    || 0,
      returns,
      pct,
      `"${(i.notes || '').replace(/"/g, '""')}"`,
    ];
  });
  return [header.join(','), ...rows.map(r => r.join(','))].join('\r\n');
}

/**
 * Convert goals array to CSV string.
 */
function goalsToCSV(goals) {
  const header = ['Name', 'Target (₹)', 'Saved (₹)', 'Remaining (₹)', 'Progress (%)', 'Target Date', 'Status', 'Notes'];
  const rows   = goals.map(g => {
    const stats = FinOS.Goals.stats(g);
    return [
      `"${(g.name || '').replace(/"/g, '""')}"`,
      g.target     || 0,
      g.current    || 0,
      stats.remaining,
      stats.percent,
      g.targetDate || '',
      g.status     || 'active',
      `"${(g.notes || '').replace(/"/g, '""')}"`,
    ];
  });
  return [header.join(','), ...rows.map(r => r.join(','))].join('\r\n');
}

/* ──────────────────────────────────────────
   STRUCTURED EXPORT BUILDERS
   Produce clean, readable JSON objects
────────────────────────────────────────── */

/**
 * Build a structured, human-readable expenses export.
 * Groups expenses by month and adds summary per month.
 */
function buildExpensesExport() {
  const all = FinOS.Expenses.getAll();

  // Group by month
  const byMonth = {};
  all.forEach(e => {
    if (!byMonth[e.month]) byMonth[e.month] = [];
    byMonth[e.month].push(e);
  });

  // Build monthly summaries
  const months = Object.keys(byMonth).sort((a, b) => b.localeCompare(a));
  const monthData = months.map(m => {
    const items      = byMonth[m];
    const total      = items.reduce((s, e) => s + (e.amount || 0), 0);
    const breakdown  = {};
    const byPerson   = {};
    items.forEach(e => {
      breakdown[e.category] = (breakdown[e.category] || 0) + e.amount;
      byPerson[e.person]    = (byPerson[e.person]    || 0) + e.amount;
    });
    return {
      month:            m,
      label:            FinOS.MonthNav.label(m),
      totalExpenses:    total,
      transactionCount: items.length,
      byCategory:       breakdown,
      byPerson,
      transactions:     items.sort((a, b) => b.date.localeCompare(a.date)),
    };
  });

  return {
    exportedAt:   FinOS.now(),
    exportType:   'expenses',
    version:      '1.0',
    totalMonths:  months.length,
    grandTotal:   all.reduce((s, e) => s + (e.amount || 0), 0),
    months:       monthData,
  };
}

/**
 * Build a structured investments export with computed fields.
 */
function buildInvestmentsExport() {
  const all = FinOS.Investments.getAll();

  const enriched = all.map(i => {
    const returns = (i.currentValue || 0) - (i.totalInvested || 0);
    const pct     = i.totalInvested > 0
      ? parseFloat((((i.currentValue - i.totalInvested) / i.totalInvested) * 100).toFixed(2))
      : 0;
    return {
      ...i,
      computedReturns:    returns,
      computedReturnsPct: pct,
    };
  });

  const alloc = FinOS.Investments.allocationByCategory();

  return {
    exportedAt:        FinOS.now(),
    exportType:        'investments',
    version:           '1.0',
    summary: {
      totalInvested:   FinOS.Investments.getTotalInvested(),
      currentValue:    FinOS.Investments.getTotalCurrentValue(),
      totalReturns:    FinOS.Investments.getTotalCurrentValue() - FinOS.Investments.getTotalInvested(),
      returnsPct:      parseFloat(FinOS.Investments.gainPercent().toFixed(2)),
      monthlyContrib:  FinOS.Investments.getTotalMonthlyContrib(),
      allocationByCategory: alloc,
    },
    investments: enriched,
    monthlyHistory: (() => {
      const hist = {};
      const d = new Date();
      for (let i = 11; i >= 0; i--) {
        const dt  = new Date(d.getFullYear(), d.getMonth() - i, 1);
        const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
        const val = FinOS.InvestmentHistory.totalForMonth(key);
        if (val !== null) hist[key] = val;
      }
      return hist;
    })(),
  };
}

/**
 * Build a structured goals export with computed fields.
 */
function buildGoalsExport() {
  const all = FinOS.Goals.getAll();

  const enriched = all.map(g => {
    const stats = FinOS.Goals.stats(g);
    return {
      ...g,
      computedRemaining:        stats.remaining,
      computedPercent:          stats.percent,
      computedMonthlyRequired:  stats.monthlyRequired,
    };
  });

  return {
    exportedAt: FinOS.now(),
    exportType: 'goals',
    version:    '1.0',
    summary: {
      totalGoals:   all.length,
      activeGoals:  all.filter(g => g.status === 'active').length,
      pausedGoals:  all.filter(g => g.status === 'paused').length,
      completedGoals: all.filter(g => g.status === 'completed').length,
      totalTarget:  all.reduce((s, g) => s + (g.target  || 0), 0),
      totalSaved:   all.reduce((s, g) => s + (g.current || 0), 0),
    },
    goals: enriched,
  };
}

/**
 * Build a full dashboard export — everything in one JSON.
 * Includes all modules + computed summaries.
 */
function buildFullExport() {
  const snap    = FinOS.Settings.getActiveMonth();
  const months  = FinOS.MonthSnapshot.getAllMonths();

  const monthSummaries = months.slice(0, 24).map(m => ({
    ...FinOS.MonthSnapshot.get(m),
    label: FinOS.MonthNav.label(m),
  }));

  return {
    exportedAt:    FinOS.now(),
    exportType:    'full',
    version:       '1.0',
    appVersion:    '1.0.0',
    activeMonth:   snap,

    summary:       FinOS.Summary.get(),
    settings:      FinOS.Settings.get(),
    customCategories: FinOS.Categories.getCustom(),

    expenses:      buildExpensesExport(),
    investments:   buildInvestmentsExport(),
    goals:         buildGoalsExport(),

    emergencyFund: {
      current:  FinOS.EmergencyFund.get(),
      history:  FinOS.EmergencyHistory.getAll(),
    },

    monthSummaries,
  };
}

/* ──────────────────────────────────────────
   IMPORT VALIDATION
────────────────────────────────────────── */

/**
 * Validate an imported JSON object.
 * Returns { valid: bool, errors: string[], warnings: string[], type: string }
 */
function validateImport(data) {
  const errors   = [];
  const warnings = [];

  if (!data || typeof data !== 'object') {
    errors.push('File is not a valid JSON object.');
    return { valid: false, errors, warnings, type: null };
  }

  // Detect export type
  let type = data.exportType || 'unknown';

  // Version check
  if (data.version && data.version !== '1.0') {
    warnings.push(`Export version ${data.version} may not be fully compatible.`);
  }

  // Type-specific validation
  if (type === 'expenses' || data.expenses) {
    const exp = data.expenses?.transactions || data.expenses?.months || data.expenses;
    if (data.expenses && typeof data.expenses !== 'object') {
      errors.push('expenses field is invalid.');
    }
  }

  if (type === 'investments' || data.investments) {
    if (data.investments && typeof data.investments !== 'object') {
      errors.push('investments field is invalid.');
    }
  }

  if (type === 'goals' || data.goals) {
    if (data.goals && typeof data.goals !== 'object') {
      errors.push('goals field is invalid.');
    }
  }

  // Full export
  if (type === 'full') {
    const required = ['summary', 'expenses', 'investments', 'goals'];
    required.forEach(k => {
      if (!data[k]) warnings.push(`Missing section: ${k}`);
    });
  }

  return {
    valid:    errors.length === 0,
    errors,
    warnings,
    type,
  };
}

/**
 * Normalise an imported data object before passing to DataIO.importAll().
 * Handles both structured (full export) and flat (legacy) formats.
 */
function normaliseImport(data) {
  // Already flat format — pass through
  if (Array.isArray(data.expenses)) return data;

  const out = {};

  // Full export wraps expenses inside buildExpensesExport() shape
  if (data.expenses && Array.isArray(data.expenses.months)) {
    const allExp = [];
    data.expenses.months.forEach(m => {
      if (Array.isArray(m.transactions)) allExp.push(...m.transactions);
    });
    out.expenses = allExp;
  } else if (data.expenses) {
    out.expenses = data.expenses;
  }

  // Investments
  if (data.investments?.investments) {
    out.investments = data.investments.investments;
  } else if (data.investments) {
    out.investments = data.investments;
  }

  // Goals
  if (data.goals?.goals) {
    out.goals = data.goals.goals;
  } else if (data.goals) {
    out.goals = data.goals;
  }

  // Emergency fund
  if (data.emergencyFund?.current) {
    out.emergency        = data.emergencyFund.current;
    out.emergencyHistory = data.emergencyFund.history
      ? data.emergencyFund.history.reduce((acc, h) => {
          acc[h.month] = h.amount;
          return acc;
        }, {})
      : {};
  }

  // Pass-through fields
  ['summary', 'settings', 'customCategories', 'investmentHistory', 'monthSnapshots'].forEach(k => {
    if (data[k] !== undefined) out[k] = data[k];
  });

  return out;
}

/* ──────────────────────────────────────────
   PUBLIC API
────────────────────────────────────────── */
window.FinExport = {
  // Download
  downloadJSON,
  downloadCSV,

  // CSV converters
  expensesToCSV,
  investmentsToCSV,
  goalsToCSV,

  // Structured builders
  buildExpensesExport,
  buildInvestmentsExport,
  buildGoalsExport,
  buildFullExport,

  // Import helpers
  validateImport,
  normaliseImport,
};
