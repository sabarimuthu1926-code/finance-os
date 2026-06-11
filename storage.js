/* ============================================================
   FinOS — Personal Finance OS
   storage.js
   Data layer: LocalStorage CRUD for all modules
   Month-aware · Timestamped · Structured
   ============================================================ */

'use strict';

/* ──────────────────────────────────────────
   STORAGE KEYS
────────────────────────────────────────── */
const KEYS = {
  // Home / summary state
  SUMMARY:        'finos_summary',          // { netWorth, totalInvestments, emergencyFund, cashAvailable, monthlySavings, activeGoal }

  // Month-keyed data (prefixed by YYYY-MM)
  EXPENSES:       'finos_expenses',         // array of expense objects
  MONTH_SNAPSHOT: 'finos_month_snapshot',   // map: { "YYYY-MM": { income, expenses, investments, savings } }

  // Module-level data
  GOALS:          'finos_goals',            // array of goal objects
  INVESTMENTS:    'finos_investments',      // array of investment objects
  INV_HISTORY:    'finos_inv_history',      // map: { "YYYY-MM": [ {id, currentValue, totalInvested} ] }

  // Emergency fund
  EMERGENCY:      'finos_emergency',        // { current, target, notes }
  EMERGENCY_HIST: 'finos_emergency_hist',   // map: { "YYYY-MM": amount }

  // Settings / meta
  SETTINGS:       'finos_settings',         // { theme, activeMonth, customCategories }
  CUSTOM_CATS:    'finos_custom_cats',      // array of category name strings
};

/* ──────────────────────────────────────────
   UTILS
────────────────────────────────────────── */

/**
 * Generate a collision-resistant unique ID.
 * Format: timestamp-base36 + 4 random hex chars
 */
function generateId() {
  return Date.now().toString(36) + Math.random().toString(16).slice(2, 6);
}

/**
 * Return current ISO timestamp string.
 */
function now() {
  return new Date().toISOString();
}

/**
 * Return current month key in "YYYY-MM" format.
 */
function currentMonthKey() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/**
 * Safe JSON parse — returns fallback if parse fails or key missing.
 */
function safeParse(raw, fallback) {
  if (raw === null || raw === undefined) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/**
 * Read from localStorage.
 */
function lsGet(key, fallback = null) {
  return safeParse(localStorage.getItem(key), fallback);
}

/**
 * Write to localStorage.
 */
function lsSet(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    console.error('[FinOS] localStorage write failed:', key, e);
    return false;
  }
}

/**
 * Remove a key from localStorage.
 */
function lsRemove(key) {
  localStorage.removeItem(key);
}

/* ──────────────────────────────────────────
   SETTINGS
────────────────────────────────────────── */
const Settings = {
  DEFAULT: {
    theme:            'dark',
    activeMonth:      currentMonthKey(),
    customCategories: [],
  },

  get() {
    return { ...this.DEFAULT, ...lsGet(KEYS.SETTINGS, {}) };
  },

  save(patch) {
    const current = this.get();
    lsSet(KEYS.SETTINGS, { ...current, ...patch });
  },

  getActiveMonth() {
    return this.get().activeMonth || currentMonthKey();
  },

  setActiveMonth(monthKey) {
    this.save({ activeMonth: monthKey });
  },

  getTheme() {
    return this.get().theme || 'dark';
  },

  setTheme(theme) {
    this.save({ theme });
  },
};

/* ──────────────────────────────────────────
   CUSTOM CATEGORIES
────────────────────────────────────────── */
const DEFAULT_CATEGORIES = [
  'Food', 'Travel', 'Shopping', 'Entertainment',
  'Medical', 'Family', 'Bills', 'Investment',
  'Education', 'Miscellaneous',
];

const Categories = {
  getAll() {
    const custom = lsGet(KEYS.CUSTOM_CATS, []);
    return [...DEFAULT_CATEGORIES, ...custom];
  },

  getCustom() {
    return lsGet(KEYS.CUSTOM_CATS, []);
  },

  addCustom(name) {
    const trimmed = (name || '').trim();
    if (!trimmed) return false;
    const existing = this.getAll().map(c => c.toLowerCase());
    if (existing.includes(trimmed.toLowerCase())) return false;
    const custom = this.getCustom();
    custom.push(trimmed);
    lsSet(KEYS.CUSTOM_CATS, custom);
    return true;
  },

  removeCustom(name) {
    const custom = this.getCustom().filter(c => c !== name);
    lsSet(KEYS.CUSTOM_CATS, custom);
  },
};

/* ──────────────────────────────────────────
   SUMMARY (Home cards)
────────────────────────────────────────── */
const Summary = {
  DEFAULT: {
    netWorth:         0,
    totalInvestments: 0,
    emergencyFund:    0,
    cashAvailable:    0,
    monthlySavings:   0,
    activeGoal:       '',
    updatedAt:        null,
  },

  get() {
    return { ...this.DEFAULT, ...lsGet(KEYS.SUMMARY, {}) };
  },

  save(patch) {
    const current = this.get();
    const updated = { ...current, ...patch, updatedAt: now() };
    lsSet(KEYS.SUMMARY, updated);
    return updated;
  },

  /**
   * Recompute netWorth from investments + emergency + cash.
   * Call after any related module update.
   */
  recompute() {
    const inv  = Investments.getTotalCurrentValue();
    const ef   = EmergencyFund.get().current || 0;
    const s    = this.get();
    const cash = s.cashAvailable || 0;
    this.save({
      totalInvestments: inv,
      emergencyFund:    ef,
      netWorth:         inv + ef + cash,
    });
  },
};

/* ──────────────────────────────────────────
   EXPENSES
────────────────────────────────────────── */

/*
  Expense schema:
  {
    id:          string,
    date:        "YYYY-MM-DD",
    month:       "YYYY-MM",
    person:      "Me" | "Partner",
    category:    string,
    amount:      number,
    description: string,
    createdAt:   ISO string,
    updatedAt:   ISO string,
  }
*/

const Expenses = {
  _all() {
    return lsGet(KEYS.EXPENSES, []);
  },

  _save(arr) {
    lsSet(KEYS.EXPENSES, arr);
  },

  /** Get all expenses for a given "YYYY-MM" month. */
  getByMonth(monthKey) {
    return this._all().filter(e => e.month === monthKey);
  },

  /** Get all expenses (any month). */
  getAll() {
    return this._all();
  },

  /** Add a new expense. Returns the created object. */
  add(data) {
    const expense = {
      id:          generateId(),
      date:        data.date        || new Date().toISOString().slice(0, 10),
      month:       data.month       || (data.date ? data.date.slice(0, 7) : currentMonthKey()),
      person:      data.person      || 'Me',
      category:    data.category    || 'Miscellaneous',
      amount:      Number(data.amount) || 0,
      description: data.description || '',
      createdAt:   now(),
      updatedAt:   now(),
    };
    const arr = this._all();
    arr.push(expense);
    this._save(arr);
    MonthSnapshot.refresh(expense.month);
    return expense;
  },

  /** Update an existing expense by id. */
  update(id, patch) {
    const arr = this._all();
    const idx = arr.findIndex(e => e.id === id);
    if (idx === -1) return null;
    const oldMonth = arr[idx].month;
    arr[idx] = { ...arr[idx], ...patch, id, updatedAt: now() };
    // re-derive month from date if date changed
    if (patch.date) {
      arr[idx].month = patch.date.slice(0, 7);
    }
    this._save(arr);
    MonthSnapshot.refresh(oldMonth);
    if (arr[idx].month !== oldMonth) MonthSnapshot.refresh(arr[idx].month);
    return arr[idx];
  },

  /** Delete an expense by id. */
  remove(id) {
    const arr = this._all();
    const idx = arr.findIndex(e => e.id === id);
    if (idx === -1) return false;
    const month = arr[idx].month;
    arr.splice(idx, 1);
    this._save(arr);
    MonthSnapshot.refresh(month);
    return true;
  },

  /** Sum of amounts for a given month. */
  totalForMonth(monthKey) {
    return this.getByMonth(monthKey)
      .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  },

  /** Category breakdown for a given month. Returns { category: total } */
  categoryBreakdown(monthKey) {
    const map = {};
    this.getByMonth(monthKey).forEach(e => {
      map[e.category] = (map[e.category] || 0) + (Number(e.amount) || 0);
    });
    return map;
  },

  /** Person breakdown for a given month. Returns { Me: total, Partner: total } */
  personBreakdown(monthKey) {
    const map = {};
    this.getByMonth(monthKey).forEach(e => {
      map[e.person] = (map[e.person] || 0) + (Number(e.amount) || 0);
    });
    return map;
  },

  /**
   * Returns last N months of expense totals.
   * Returns array of { month: "YYYY-MM", total: number }
   */
  trendData(months = 6) {
    const result = [];
    const d = new Date();
    for (let i = months - 1; i >= 0; i--) {
      const dt = new Date(d.getFullYear(), d.getMonth() - i, 1);
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      result.push({ month: key, total: this.totalForMonth(key) });
    }
    return result;
  },
};

/* ──────────────────────────────────────────
   GOALS
────────────────────────────────────────── */

/*
  Goal schema:
  {
    id:           string,
    name:         string,
    target:       number,
    current:      number,
    targetDate:   "YYYY-MM-DD" | "",
    notes:        string,
    status:       "active" | "paused" | "completed",
    createdAt:    ISO string,
    updatedAt:    ISO string,
  }
*/

const Goals = {
  _all() {
    return lsGet(KEYS.GOALS, []);
  },

  _save(arr) {
    lsSet(KEYS.GOALS, arr);
  },

  getAll() {
    return this._all();
  },

  getActive() {
    return this._all().filter(g => g.status === 'active');
  },

  getById(id) {
    return this._all().find(g => g.id === id) || null;
  },

  add(data) {
    const goal = {
      id:         generateId(),
      name:       data.name       || 'New Goal',
      target:     Number(data.target)  || 0,
      current:    Number(data.current) || 0,
      targetDate: data.targetDate || '',
      notes:      data.notes      || '',
      status:     'active',
      createdAt:  now(),
      updatedAt:  now(),
    };
    const arr = this._all();
    arr.push(goal);
    this._save(arr);
    return goal;
  },

  update(id, patch) {
    const arr = this._all();
    const idx = arr.findIndex(g => g.id === id);
    if (idx === -1) return null;
    arr[idx] = { ...arr[idx], ...patch, id, updatedAt: now() };
    this._save(arr);
    return arr[idx];
  },

  remove(id) {
    const arr = this._all().filter(g => g.id !== id);
    this._save(arr);
    return true;
  },

  pause(id) {
    return this.update(id, { status: 'paused' });
  },

  resume(id) {
    return this.update(id, { status: 'active' });
  },

  /**
   * Computed stats for a goal.
   * Returns { remaining, percent, monthlyRequired }
   */
  stats(goal) {
    const remaining = Math.max(0, goal.target - goal.current);
    const percent   = goal.target > 0
      ? Math.min(100, Math.round((goal.current / goal.target) * 100))
      : 0;

    let monthlyRequired = 0;
    if (goal.targetDate && remaining > 0) {
      const today    = new Date();
      const deadline = new Date(goal.targetDate);
      const months   = Math.max(1,
        (deadline.getFullYear() - today.getFullYear()) * 12 +
        (deadline.getMonth() - today.getMonth())
      );
      monthlyRequired = Math.ceil(remaining / months);
    }

    return { remaining, percent, monthlyRequired };
  },
};

/* ──────────────────────────────────────────
   INVESTMENTS
────────────────────────────────────────── */

/*
  Investment schema:
  {
    id:                string,
    name:              string,
    category:          "Mutual Fund" | "Stocks" | "Gold" | "FD" | "PPF" | "EPF" | "Cash",
    monthlyContrib:    number,
    totalInvested:     number,
    currentValue:      number,
    notes:             string,
    createdAt:         ISO string,
    updatedAt:         ISO string,
  }
*/

const Investments = {
  _all() {
    return lsGet(KEYS.INVESTMENTS, []);
  },

  _save(arr) {
    lsSet(KEYS.INVESTMENTS, arr);
  },

  getAll() {
    return this._all();
  },

  getById(id) {
    return this._all().find(i => i.id === id) || null;
  },

  add(data) {
    const inv = {
      id:             generateId(),
      name:           data.name            || 'Investment',
      category:       data.category        || 'Mutual Fund',
      monthlyContrib: Number(data.monthlyContrib)  || 0,
      totalInvested:  Number(data.totalInvested)   || 0,
      currentValue:   Number(data.currentValue)    || 0,
      notes:          data.notes           || '',
      createdAt:      now(),
      updatedAt:      now(),
    };
    const arr = this._all();
    arr.push(inv);
    this._save(arr);
    // Snapshot this month
    InvestmentHistory.snapshotMonth(currentMonthKey());
    Summary.recompute();
    return inv;
  },

  update(id, patch) {
    const arr = this._all();
    const idx = arr.findIndex(i => i.id === id);
    if (idx === -1) return null;
    arr[idx] = { ...arr[idx], ...patch, id, updatedAt: now() };
    this._save(arr);
    InvestmentHistory.snapshotMonth(currentMonthKey());
    Summary.recompute();
    return arr[idx];
  },

  remove(id) {
    const arr = this._all().filter(i => i.id !== id);
    this._save(arr);
    Summary.recompute();
    return true;
  },

  /** Sum of all currentValue across investments. */
  getTotalCurrentValue() {
    return this._all().reduce((s, i) => s + (Number(i.currentValue) || 0), 0);
  },

  /** Sum of all totalInvested. */
  getTotalInvested() {
    return this._all().reduce((s, i) => s + (Number(i.totalInvested) || 0), 0);
  },

  /** Total monthly SIP/contribution. */
  getTotalMonthlyContrib() {
    return this._all().reduce((s, i) => s + (Number(i.monthlyContrib) || 0), 0);
  },

  /** Allocation map by category: { category: currentValue } */
  allocationByCategory() {
    const map = {};
    this._all().forEach(i => {
      map[i.category] = (map[i.category] || 0) + (Number(i.currentValue) || 0);
    });
    return map;
  },

  /** Overall gain/loss percentage. */
  gainPercent() {
    const invested = this.getTotalInvested();
    const value    = this.getTotalCurrentValue();
    if (invested === 0) return 0;
    return ((value - invested) / invested) * 100;
  },
};

/* ──────────────────────────────────────────
   INVESTMENT HISTORY (monthly snapshots)
────────────────────────────────────────── */
const InvestmentHistory = {
  _map() {
    return lsGet(KEYS.INV_HISTORY, {});
  },

  _save(map) {
    lsSet(KEYS.INV_HISTORY, map);
  },

  /** Snapshot all investments for a given month key. */
  snapshotMonth(monthKey) {
    const map = this._map();
    map[monthKey] = Investments.getAll().map(i => ({
      id:           i.id,
      name:         i.name,
      category:     i.category,
      currentValue: i.currentValue,
      totalInvested:i.totalInvested,
    }));
    this._save(map);
  },

  /** Get snapshot for a month. Returns array or null. */
  getMonth(monthKey) {
    return this._map()[monthKey] || null;
  },

  /** Total current value for a given past month. */
  totalForMonth(monthKey) {
    const snap = this.getMonth(monthKey);
    if (!snap) return null;
    return snap.reduce((s, i) => s + (Number(i.currentValue) || 0), 0);
  },

  /**
   * Trend: last N months of investment values.
   * Returns [ { month, total } ]
   */
  trendData(months = 6) {
    const result = [];
    const d = new Date();
    for (let i = months - 1; i >= 0; i--) {
      const dt  = new Date(d.getFullYear(), d.getMonth() - i, 1);
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      result.push({ month: key, total: this.totalForMonth(key) ?? 0 });
    }
    return result;
  },
};

/* ──────────────────────────────────────────
   EMERGENCY FUND
────────────────────────────────────────── */
const EmergencyFund = {
  DEFAULT: { current: 0, target: 0, notes: '', updatedAt: null },

  get() {
    return { ...this.DEFAULT, ...lsGet(KEYS.EMERGENCY, {}) };
  },

  save(patch) {
    const current = this.get();
    const updated = { ...current, ...patch, updatedAt: now() };
    lsSet(KEYS.EMERGENCY, updated);
    // Record monthly history
    EmergencyHistory.record(currentMonthKey(), updated.current);
    Summary.recompute();
    return updated;
  },

  percent() {
    const ef = this.get();
    if (!ef.target || ef.target === 0) return 0;
    return Math.min(100, Math.round((ef.current / ef.target) * 100));
  },
};

/* ──────────────────────────────────────────
   EMERGENCY FUND HISTORY
────────────────────────────────────────── */
const EmergencyHistory = {
  _map() {
    return lsGet(KEYS.EMERGENCY_HIST, {});
  },

  /** Record the EF amount for a month. */
  record(monthKey, amount) {
    const map = this._map();
    map[monthKey] = Number(amount) || 0;
    lsSet(KEYS.EMERGENCY_HIST, map);
  },

  /** Get all history entries sorted descending by month. */
  getAll() {
    const map = this._map();
    return Object.entries(map)
      .map(([month, amount]) => ({ month, amount }))
      .sort((a, b) => (a.month < b.month ? 1 : -1));
  },

  /** Get amount for a specific month. */
  getMonth(monthKey) {
    return this._map()[monthKey] ?? null;
  },
};

/* ──────────────────────────────────────────
   MONTH SNAPSHOT
   Auto-calculated per month: income, expenses, investments, savings
────────────────────────────────────────── */
const MonthSnapshot = {
  _map() {
    return lsGet(KEYS.MONTH_SNAPSHOT, {});
  },

  _save(map) {
    lsSet(KEYS.MONTH_SNAPSHOT, map);
  },

  /** Refresh snapshot for a given month. */
  refresh(monthKey) {
    const map      = this._map();
    const expenses = Expenses.totalForMonth(monthKey);
    const invSnap  = InvestmentHistory.totalForMonth(monthKey) ?? Investments.getTotalCurrentValue();
    const existing = map[monthKey] || {};
    map[monthKey]  = {
      month:       monthKey,
      income:      existing.income      || 0,
      expenses,
      investments: invSnap,
      savings:     Math.max(0, (existing.income || 0) - expenses),
      updatedAt:   now(),
    };
    this._save(map);
    return map[monthKey];
  },

  /** Set income for a month manually. */
  setIncome(monthKey, income) {
    const map = this._map();
    const existing = map[monthKey] || {};
    map[monthKey] = {
      ...existing,
      month:    monthKey,
      income:   Number(income) || 0,
      savings:  Math.max(0, (Number(income) || 0) - (existing.expenses || 0)),
      updatedAt: now(),
    };
    this._save(map);
    return map[monthKey];
  },

  /** Get snapshot for a month. Auto-refreshes if missing. */
  get(monthKey) {
    const map = this._map();
    if (!map[monthKey]) return this.refresh(monthKey);
    return map[monthKey];
  },

  /** All months that have any data, sorted descending. */
  getAllMonths() {
    const snapMonths = Object.keys(this._map());
    const expMonths  = [...new Set(Expenses.getAll().map(e => e.month))];
    const all        = [...new Set([...snapMonths, ...expMonths])];
    return all.sort((a, b) => (a < b ? 1 : -1));
  },

  /**
   * Savings trend: last N months.
   * Returns [ { month, savings } ]
   */
  savingsTrend(months = 6) {
    const result = [];
    const d = new Date();
    for (let i = months - 1; i >= 0; i--) {
      const dt  = new Date(d.getFullYear(), d.getMonth() - i, 1);
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const snap = this.get(key);
      result.push({ month: key, savings: snap.savings || 0 });
    }
    return result;
  },
};

/* ──────────────────────────────────────────
   EXPORT / IMPORT
────────────────────────────────────────── */
const DataIO = {
  /**
   * Export a full snapshot of all data.
   * Returns a plain JS object (not a string).
   */
  exportAll() {
    return {
      exportedAt:       now(),
      version:          '1.0',
      summary:          Summary.get(),
      settings:         Settings.get(),
      customCategories: Categories.getCustom(),
      expenses:         Expenses.getAll(),
      goals:            Goals.getAll(),
      investments:      Investments.getAll(),
      investmentHistory:lsGet(KEYS.INV_HISTORY, {}),
      emergency:        EmergencyFund.get(),
      emergencyHistory: lsGet(KEYS.EMERGENCY_HIST, {}),
      monthSnapshots:   lsGet(KEYS.MONTH_SNAPSHOT, {}),
    };
  },

  exportExpenses() {
    return { exportedAt: now(), version: '1.0', expenses: Expenses.getAll() };
  },

  exportGoals() {
    return { exportedAt: now(), version: '1.0', goals: Goals.getAll() };
  },

  exportInvestments() {
    return {
      exportedAt:  now(),
      version:     '1.0',
      investments: Investments.getAll(),
      history:     lsGet(KEYS.INV_HISTORY, {}),
    };
  },

  /**
   * Import data from a parsed JSON object.
   * Supports partial imports (only keys present in the object are written).
   * Returns { success: bool, message: string }
   */
  importAll(data) {
    try {
      if (!data || typeof data !== 'object') throw new Error('Invalid data');

      if (data.summary)          lsSet(KEYS.SUMMARY,        data.summary);
      if (data.settings)         lsSet(KEYS.SETTINGS,       data.settings);
      if (data.customCategories) lsSet(KEYS.CUSTOM_CATS,    data.customCategories);
      if (data.expenses)         lsSet(KEYS.EXPENSES,        data.expenses);
      if (data.goals)            lsSet(KEYS.GOALS,           data.goals);
      if (data.investments)      lsSet(KEYS.INVESTMENTS,     data.investments);
      if (data.investmentHistory)lsSet(KEYS.INV_HISTORY,    data.investmentHistory);
      if (data.emergency)        lsSet(KEYS.EMERGENCY,       data.emergency);
      if (data.emergencyHistory) lsSet(KEYS.EMERGENCY_HIST, data.emergencyHistory);
      if (data.monthSnapshots)   lsSet(KEYS.MONTH_SNAPSHOT, data.monthSnapshots);

      return { success: true, message: 'Data imported successfully.' };
    } catch (e) {
      return { success: false, message: e.message || 'Import failed.' };
    }
  },

  /**
   * Wipe ALL FinOS data from localStorage.
   */
  resetAll() {
    Object.values(KEYS).forEach(k => lsRemove(k));
  },
};

/* ──────────────────────────────────────────
   MONTH NAVIGATION HELPERS
────────────────────────────────────────── */
const MonthNav = {
  /** Format "YYYY-MM" → "Jan 2026" */
  label(monthKey) {
    if (!monthKey) return '';
    const [y, m] = monthKey.split('-').map(Number);
    const date   = new Date(y, m - 1, 1);
    return date.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
  },

  /** All months from a given start up to now, descending. */
  range(startYear = 2024) {
    const months = [];
    const now    = new Date();
    let   y      = now.getFullYear();
    let   m      = now.getMonth() + 1; // 1-based

    while (y > startYear || (y === startYear && m >= 1)) {
      months.push(`${y}-${String(m).padStart(2, '0')}`);
      m--;
      if (m === 0) { m = 12; y--; }
    }
    return months;
  },

  /** Previous month key from a given key. */
  prev(monthKey) {
    const [y, m] = monthKey.split('-').map(Number);
    if (m === 1) return `${y - 1}-12`;
    return `${y}-${String(m - 1).padStart(2, '0')}`;
  },

  /** Next month key from a given key. */
  next(monthKey) {
    const [y, m] = monthKey.split('-').map(Number);
    if (m === 12) return `${y + 1}-01`;
    return `${y}-${String(m + 1).padStart(2, '0')}`;
  },
};

/* ──────────────────────────────────────────
   FORMATTING HELPERS (shared across modules)
────────────────────────────────────────── */
const Fmt = {
  /**
   * Format a number as Indian Rupee.
   * e.g. 125000 → "₹1,25,000"
   */
  currency(n, compact = false) {
    const num = Number(n) || 0;
    if (compact) {
      if (num >= 1_00_00_000) return `₹${(num / 1_00_00_000).toFixed(1)}Cr`;
      if (num >= 1_00_000)    return `₹${(num / 1_00_000).toFixed(1)}L`;
      if (num >= 1_000)       return `₹${(num / 1_000).toFixed(1)}K`;
      return `₹${num}`;
    }
    return new Intl.NumberFormat('en-IN', {
      style:    'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(num);
  },

  /** Format a percentage with sign. e.g. 12.5 → "+12.5%" */
  percent(n, showSign = false) {
    const num = Number(n) || 0;
    const s   = num.toFixed(1) + '%';
    return showSign ? (num >= 0 ? '+' + s : s) : s;
  },

  /** Format a date string "YYYY-MM-DD" → "10 Jun 2026" */
  date(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr + 'T00:00:00');
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  },

  /** Compact date: "YYYY-MM-DD" → "10 Jun" */
  dateShort(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr + 'T00:00:00');
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  },
};

/* ──────────────────────────────────────────
   PUBLIC API
   Attach everything to window for access by other scripts
────────────────────────────────────────── */
window.FinOS = {
  // Constants
  KEYS,
  DEFAULT_CATEGORIES,

  // Modules
  Settings,
  Categories,
  Summary,
  Expenses,
  Goals,
  Investments,
  InvestmentHistory,
  EmergencyFund,
  EmergencyHistory,
  MonthSnapshot,
  DataIO,
  MonthNav,
  Fmt,

  // Utilities
  generateId,
  now,
  currentMonthKey,
};
