/* ============================================================
   FinOS — Personal Finance OS
   app.js
   Application controller: navigation, rendering, modals, events
   ============================================================ */

'use strict';

/* ──────────────────────────────────────────
   STATE
────────────────────────────────────────── */
const AppState = {
  activePage:       'home',
  activeMonth:      '',
  expenseFilter:    { person: 'all', category: 'all', sort: 'date-desc' },
  investFilter:     'all',
  goalsFilter:      'all',
  analyticsRange:   6,
  pendingDeleteCb:  null,
  editingExpenseId: null,
  editingGoalId:    null,
  editingInvestId:  null,
};

/* ──────────────────────────────────────────
   DOM CACHE
────────────────────────────────────────── */
const $ = id => document.getElementById(id);
const $$ = sel => document.querySelectorAll(sel);

/* ──────────────────────────────────────────
   TOAST
────────────────────────────────────────── */
let _toastTimer = null;
function showToast(msg, type = 'success') {
  const t = $('toast');
  t.textContent = msg;
  t.className   = `toast ${type}`;
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => { t.classList.add('hidden'); }, 2800);
}

/* ──────────────────────────────────────────
   MODAL HELPERS
────────────────────────────────────────── */
function openModal(id) {
  const el = $(id);
  if (!el) return;
  el.classList.remove('hidden');
  el.setAttribute('aria-hidden', 'false');
  // Trap focus on first focusable element
  const first = el.querySelector('input, select, textarea, button:not([data-close])');
  if (first) setTimeout(() => first.focus(), 60);
}

function closeModal(id) {
  const el = $(id);
  if (!el) return;
  el.classList.add('hidden');
  el.setAttribute('aria-hidden', 'true');
}

function closeAllModals() {
  $$('.modal-overlay').forEach(m => {
    m.classList.add('hidden');
    m.setAttribute('aria-hidden', 'true');
  });
}

/* ──────────────────────────────────────────
   NAVIGATION
────────────────────────────────────────── */
function navigateTo(page) {
  // Hide all pages
  $$('.page').forEach(p => {
    p.classList.remove('active');
    p.classList.add('hidden');
  });

  // Show target page
  const target = $(`page-${page}`);
  if (!target) return;
  target.classList.remove('hidden');
  target.classList.add('active');

  // Update nav items
  $$('.nav-item').forEach(btn => {
    const isActive = btn.dataset.page === page;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-current', isActive ? 'page' : 'false');
  });

  AppState.activePage = page;

  // Refresh the active page
  switch (page) {
    case 'home':        renderHome();        break;
    case 'expenses':    renderExpenses();    break;
    case 'goals':       renderGoals();       break;
    case 'investments': renderInvestments(); break;
    case 'analytics':   renderAnalytics();   break;
    case 'settings':    renderSettings();    break;
  }
}

/* ──────────────────────────────────────────
   MONTH LABEL (header)
────────────────────────────────────────── */
function updateHeaderMonth() {
  const el = $('header-month-label');
  if (el) el.textContent = FinOS.MonthNav.label(AppState.activeMonth);
}

/* ──────────────────────────────────────────
   PAGE: HOME
────────────────────────────────────────── */
function renderHome() {
  const { Fmt, Summary, Goals, MonthSnapshot, MonthNav } = FinOS;
  const s     = Summary.get();
  const month = AppState.activeMonth;
  const snap  = MonthSnapshot.get(month);

  // Hero
  $('hw-net-worth').textContent = Fmt.currency(s.netWorth);

  // Delta vs last month
  const prevMonth = MonthNav.prev(month);
  const prevSnap  = MonthSnapshot.get(prevMonth);
  const prevNW    = (prevSnap.investments || 0) + (prevSnap.income || 0);
  const deltaEl   = $('hw-nw-delta');
  if (prevNW > 0) {
    const diff = s.netWorth - prevNW;
    deltaEl.textContent = Fmt.currency(Math.abs(diff), true);
    deltaEl.className   = `delta-badge ${diff >= 0 ? 'positive' : 'negative'}`;
  } else {
    deltaEl.textContent = '—';
    deltaEl.className   = 'delta-badge';
  }

  // Summary cards
  $('hw-investments').textContent = Fmt.currency(s.totalInvestments);
  $('hw-emergency').textContent   = Fmt.currency(s.emergencyFund);
  $('hw-cash').textContent        = Fmt.currency(s.cashAvailable);
  $('hw-savings').textContent     = Fmt.currency(s.monthlySavings);

  // This month strip
  $('hw-month-income').textContent  = Fmt.currency(snap.income   || 0);
  $('hw-month-expense').textContent = Fmt.currency(snap.expenses || 0);
  $('hw-month-saved').textContent   = Fmt.currency(snap.savings  || 0);
  $('home-current-month-label').textContent = MonthNav.label(month);

  // Active goal
  renderHomeActiveGoal(Goals, Fmt, s.activeGoal);
}

function renderHomeActiveGoal(Goals, Fmt, activeGoalId) {
  const container = $('home-active-goal');
  const goals     = Goals.getActive();
  let   goal      = activeGoalId ? Goals.getById(activeGoalId) : null;
  if (!goal && goals.length) goal = goals[0];

  if (!goal) {
    container.innerHTML = `
      <div class="empty-state">
        <span class="empty-icon" aria-hidden="true">🎯</span>
        <p>No active goal yet.<br/>Add one in Goals.</p>
      </div>`;
    return;
  }

  const stats = Goals.stats(goal);
  container.innerHTML = `
    <div class="agc-header">
      <span class="agc-name">${escHtml(goal.name)}</span>
      <span class="agc-pct">${stats.percent}%</span>
    </div>
    <div class="goal-progress-bar">
      <div class="goal-progress-fill" style="width:${stats.percent}%"></div>
    </div>
    <div class="agc-row">
      <span class="agc-sub">${Fmt.currency(goal.current, true)} saved</span>
      <span class="agc-sub">${Fmt.currency(goal.target, true)} target</span>
    </div>
    ${stats.monthlyRequired > 0
      ? `<div class="agc-monthly">Need ${Fmt.currency(stats.monthlyRequired, true)}/mo</div>`
      : ''}`;
}

/* ──────────────────────────────────────────
   PAGE: EXPENSES
────────────────────────────────────────── */
function renderExpenses() {
  const { Fmt, Expenses } = FinOS;
  const month  = AppState.activeMonth;
  const { person, category, sort } = AppState.expenseFilter;

  let items = Expenses.getByMonth(month);

  // Filter
  if (person !== 'all') items = items.filter(e => e.person === person);
  if (category !== 'all') items = items.filter(e => e.category === category);

  // Sort
  if (sort === 'date-desc') items.sort((a, b) => b.date.localeCompare(a.date));
  else if (sort === 'date-asc') items.sort((a, b) => a.date.localeCompare(b.date));
  else if (sort === 'amount-desc') items.sort((a, b) => b.amount - a.amount);
  else if (sort === 'amount-asc') items.sort((a, b) => a.amount - b.amount);

  // Stats bar
  const allItems = Expenses.getByMonth(month);
  const total    = allItems.reduce((s, e) => s + e.amount, 0);
  const breakdown = Expenses.categoryBreakdown(month);
  const topCat   = Object.entries(breakdown).sort((a, b) => b[1] - a[1])[0];

  $('exp-total-amount').textContent = Fmt.currency(total);
  $('exp-total-count').textContent  = allItems.length;
  $('exp-top-category').textContent = topCat ? topCat[0] : '—';

  // Sync category chips with custom categories
  refreshExpenseCategoryChips();

  // List
  const list = $('expense-list');
  if (!items.length) {
    list.innerHTML = `
      <div class="empty-state">
        <span class="empty-icon" aria-hidden="true">💸</span>
        <p>No expenses found.<br/>Tap + to add one.</p>
      </div>`;
    return;
  }

  // Group by date
  const grouped = {};
  items.forEach(e => {
    if (!grouped[e.date]) grouped[e.date] = [];
    grouped[e.date].push(e);
  });

  let html = '';
  const dates = Object.keys(grouped).sort((a, b) =>
    sort === 'date-asc' ? a.localeCompare(b) : b.localeCompare(a)
  );

  dates.forEach(date => {
    const dayTotal = grouped[date].reduce((s, e) => s + e.amount, 0);
    html += `
      <div class="expense-date-group">
        <div class="expense-date-header">
          <span class="expense-date-label">${Fmt.date(date)}</span>
          <span class="expense-date-total">${Fmt.currency(dayTotal)}</span>
        </div>`;
    grouped[date].forEach(e => {
      html += renderExpenseRow(e, Fmt);
    });
    html += `</div>`;
  });

  list.innerHTML = html;

  // Bind item actions
  list.querySelectorAll('[data-edit-expense]').forEach(btn => {
    btn.addEventListener('click', () => openEditExpense(btn.dataset.editExpense));
  });
  list.querySelectorAll('[data-delete-expense]').forEach(btn => {
    btn.addEventListener('click', () => confirmDelete(
      `Delete this expense?`,
      () => {
        FinOS.Expenses.remove(btn.dataset.deleteExpense);
        renderExpenses();
        showToast('Expense deleted');
      }
    ));
  });
}

function renderExpenseRow(e, Fmt) {
  return `
    <div class="expense-item glass-card" role="listitem">
      <div class="expense-item-left">
        <span class="cat-dot" data-cat-color="${escHtml(e.category)}"></span>
        <div class="expense-item-info">
          <span class="expense-item-cat">${escHtml(e.category)}</span>
          ${e.description ? `<span class="expense-item-desc">${escHtml(e.description)}</span>` : ''}
        </div>
      </div>
      <div class="expense-item-right">
        <span class="expense-item-amount">${Fmt.currency(e.amount)}</span>
        <span class="expense-item-person ${e.person === 'Partner' ? 'partner' : ''}">${escHtml(e.person)}</span>
        <div class="expense-item-actions">
          <button class="icon-btn-sm" data-edit-expense="${e.id}" aria-label="Edit expense">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
              <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
            </svg>
          </button>
          <button class="icon-btn-sm danger" data-delete-expense="${e.id}" aria-label="Delete expense">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="3 6 5 6 21 6"/>
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
              <path d="M10 11v6M14 11v6"/>
            </svg>
          </button>
        </div>
      </div>
    </div>`;
}

function refreshExpenseCategoryChips() {
  const row    = $('expense-category-filter');
  if (!row) return;
  const cats   = FinOS.Categories.getAll();
  const active = AppState.expenseFilter.category;
  row.innerHTML = `<button class="cat-chip ${active === 'all' ? 'active' : ''}" data-cat="all">All</button>` +
    cats.map(c => `<button class="cat-chip ${active === c ? 'active' : ''}" data-cat="${escHtml(c)}">${escHtml(c)}</button>`).join('');

  row.querySelectorAll('.cat-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      AppState.expenseFilter.category = btn.dataset.cat;
      row.querySelectorAll('.cat-chip').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      renderExpenses();
    });
  });
}

/* ──────────────────────────────────────────
   PAGE: GOALS
────────────────────────────────────────── */
function renderGoals() {
  const { Fmt, Goals } = FinOS;
  let goals = Goals.getAll();

  // Filter
  const f = AppState.goalsFilter;
  if (f !== 'all') goals = goals.filter(g => g.status === f);

  // Summary
  const all = Goals.getAll();
  $('goals-total-saved').textContent  = Fmt.currency(all.reduce((s, g) => s + g.current, 0));
  $('goals-total-target').textContent = Fmt.currency(all.reduce((s, g) => s + g.target, 0));
  $('goals-count').textContent        = all.length;

  const list = $('goals-list');
  if (!goals.length) {
    list.innerHTML = `
      <div class="empty-state">
        <span class="empty-icon" aria-hidden="true">🎯</span>
        <p>No goals found.<br/>Tap + to add one.</p>
      </div>`;
    return;
  }

  list.innerHTML = goals.map(g => renderGoalCard(g, Fmt, Goals)).join('');

  list.querySelectorAll('[data-edit-goal]').forEach(btn => {
    btn.addEventListener('click', () => openEditGoal(btn.dataset.editGoal));
  });
  list.querySelectorAll('[data-delete-goal]').forEach(btn => {
    btn.addEventListener('click', () => confirmDelete(
      `Delete goal "${escHtml(Goals.getById(btn.dataset.deleteGoal)?.name || '')}"?`,
      () => {
        FinOS.Goals.remove(btn.dataset.deleteGoal);
        renderGoals();
        showToast('Goal deleted');
      }
    ));
  });
  list.querySelectorAll('[data-pause-goal]').forEach(btn => {
    btn.addEventListener('click', () => {
      FinOS.Goals.pause(btn.dataset.pauseGoal);
      renderGoals();
      showToast('Goal paused');
    });
  });
  list.querySelectorAll('[data-resume-goal]').forEach(btn => {
    btn.addEventListener('click', () => {
      FinOS.Goals.resume(btn.dataset.resumeGoal);
      renderGoals();
      showToast('Goal resumed');
    });
  });
}

function renderGoalCard(g, Fmt, Goals) {
  const stats = Goals.stats(g);
  const statusClass = g.status === 'paused' ? 'goal-paused' : g.status === 'completed' ? 'goal-completed' : '';

  return `
    <div class="goal-card glass-card ${statusClass}" role="listitem">
      <div class="goal-card-header">
        <div class="goal-card-title-row">
          <span class="goal-card-name">${escHtml(g.name)}</span>
          <span class="goal-card-pct">${stats.percent}%</span>
        </div>
        ${g.status === 'paused' ? '<span class="goal-status-badge paused">Paused</span>' : ''}
        ${g.status === 'completed' ? '<span class="goal-status-badge completed">Completed</span>' : ''}
      </div>

      <div class="goal-progress-bar">
        <div class="goal-progress-fill" style="width:${stats.percent}%"></div>
      </div>

      <div class="goal-card-stats">
        <div class="goal-stat">
          <span class="goal-stat-label">Saved</span>
          <span class="goal-stat-value">${Fmt.currency(g.current)}</span>
        </div>
        <div class="goal-stat">
          <span class="goal-stat-label">Target</span>
          <span class="goal-stat-value">${Fmt.currency(g.target)}</span>
        </div>
        <div class="goal-stat">
          <span class="goal-stat-label">Remaining</span>
          <span class="goal-stat-value expense-color">${Fmt.currency(stats.remaining)}</span>
        </div>
      </div>

      ${stats.monthlyRequired > 0 ? `
        <div class="goal-monthly-req">
          <span>₹${stats.monthlyRequired.toLocaleString('en-IN')}/mo needed</span>
          ${g.targetDate ? `<span>by ${Fmt.date(g.targetDate)}</span>` : ''}
        </div>` : ''}

      ${g.notes ? `<p class="goal-notes">${escHtml(g.notes)}</p>` : ''}

      <div class="goal-card-actions">
        <button class="btn-icon-text" data-edit-goal="${g.id}" aria-label="Edit goal">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          Edit
        </button>
        ${g.status === 'active'
          ? `<button class="btn-icon-text" data-pause-goal="${g.id}" aria-label="Pause goal">
               <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>
               Pause
             </button>`
          : `<button class="btn-icon-text" data-resume-goal="${g.id}" aria-label="Resume goal">
               <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"/></svg>
               Resume
             </button>`}
        <button class="btn-icon-text danger" data-delete-goal="${g.id}" aria-label="Delete goal">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
          Delete
        </button>
      </div>
    </div>`;
}

/* ──────────────────────────────────────────
   PAGE: INVESTMENTS
────────────────────────────────────────── */
function renderInvestments() {
  const { Fmt, Investments } = FinOS;
  let items = Investments.getAll();

  const f = AppState.investFilter;
  if (f !== 'all') items = items.filter(i => i.category === f);

  // Summary strip
  const totalInvested = Investments.getTotalInvested();
  const totalValue    = Investments.getTotalCurrentValue();
  const returns       = totalValue - totalInvested;
  const gainPct       = Investments.gainPercent();

  $('inv-total-invested').textContent = Fmt.currency(totalInvested);
  $('inv-current-value').textContent  = Fmt.currency(totalValue);

  const retEl = $('inv-returns');
  retEl.textContent = `${Fmt.currency(Math.abs(returns), true)} (${Fmt.percent(gainPct, true)})`;
  retEl.className   = `is-value ${returns >= 0 ? 'income-color' : 'expense-color'}`;

  // Allocation bar
  renderAllocationBar();

  const list = $('investments-list');
  if (!items.length) {
    list.innerHTML = `
      <div class="empty-state">
        <span class="empty-icon" aria-hidden="true">📈</span>
        <p>No investments found.<br/>Tap + to start tracking.</p>
      </div>`;
    return;
  }

  list.innerHTML = items.map(i => renderInvestmentCard(i, Fmt)).join('');

  list.querySelectorAll('[data-edit-invest]').forEach(btn => {
    btn.addEventListener('click', () => openEditInvestment(btn.dataset.editInvest));
  });
  list.querySelectorAll('[data-delete-invest]').forEach(btn => {
    btn.addEventListener('click', () => confirmDelete(
      `Delete "${escHtml(FinOS.Investments.getById(btn.dataset.deleteInvest)?.name || '')}"?`,
      () => {
        FinOS.Investments.remove(btn.dataset.deleteInvest);
        renderInvestments();
        showToast('Investment deleted');
      }
    ));
  });
}

function renderInvestmentCard(inv, Fmt) {
  const returns  = inv.currentValue - inv.totalInvested;
  const gainPct  = inv.totalInvested > 0
    ? ((inv.currentValue - inv.totalInvested) / inv.totalInvested) * 100
    : 0;
  const catColor = getCatColor(inv.category);

  return `
    <div class="invest-card glass-card" role="listitem">
      <div class="invest-card-header">
        <div class="invest-card-title-row">
          <span class="invest-cat-dot" style="background:${catColor}"></span>
          <span class="invest-card-name">${escHtml(inv.name)}</span>
          <span class="invest-cat-badge">${escHtml(inv.category)}</span>
        </div>
        <div class="invest-card-actions">
          <button class="icon-btn-sm" data-edit-invest="${inv.id}" aria-label="Edit investment">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
          <button class="icon-btn-sm danger" data-delete-invest="${inv.id}" aria-label="Delete investment">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
          </button>
        </div>
      </div>
      <div class="invest-card-stats">
        <div class="invest-stat">
          <span class="invest-stat-label">Invested</span>
          <span class="invest-stat-value">${Fmt.currency(inv.totalInvested)}</span>
        </div>
        <div class="invest-stat">
          <span class="invest-stat-label">Current</span>
          <span class="invest-stat-value invest-color">${Fmt.currency(inv.currentValue)}</span>
        </div>
        <div class="invest-stat">
          <span class="invest-stat-label">Returns</span>
          <span class="invest-stat-value ${returns >= 0 ? 'income-color' : 'expense-color'}">${Fmt.percent(gainPct, true)}</span>
        </div>
      </div>
      ${inv.monthlyContrib > 0 ? `<div class="invest-monthly">SIP: ${Fmt.currency(inv.monthlyContrib)}/mo</div>` : ''}
      ${inv.notes ? `<p class="invest-notes">${escHtml(inv.notes)}</p>` : ''}
    </div>`;
}

function renderAllocationBar() {
  const bar    = $('invest-allocation-bar');
  const legend = $('invest-allocation-legend');
  if (!bar || !legend) return;

  const alloc = FinOS.Investments.allocationByCategory();
  const total = Object.values(alloc).reduce((s, v) => s + v, 0);

  if (total === 0) {
    bar.innerHTML    = `<div class="alloc-segment" style="width:100%;background:var(--color-border)"></div>`;
    legend.innerHTML = '';
    return;
  }

  bar.innerHTML = Object.entries(alloc).map(([cat, val]) => {
    const pct   = ((val / total) * 100).toFixed(1);
    const color = getCatColor(cat);
    return `<div class="alloc-segment" style="width:${pct}%;background:${color}" title="${cat}: ${pct}%"></div>`;
  }).join('');

  legend.innerHTML = Object.entries(alloc).map(([cat, val]) => {
    const pct   = ((val / total) * 100).toFixed(1);
    const color = getCatColor(cat);
    return `
      <span class="alloc-legend-item">
        <span class="alloc-legend-dot" style="background:${color}"></span>
        <span>${escHtml(cat)} ${pct}%</span>
      </span>`;
  }).join('');
}

/* ──────────────────────────────────────────
   PAGE: ANALYTICS
────────────────────────────────────────── */
function renderAnalytics() {
  // Charts are handled by charts.js
  if (window.FinCharts) {
    FinCharts.renderAll(AppState.analyticsRange);
  }
}

/* ──────────────────────────────────────────
   PAGE: SETTINGS
────────────────────────────────────────── */
function renderSettings() {
  const theme = FinOS.Settings.getTheme();
  const toggle = $('toggle-theme');
  if (toggle) toggle.checked = theme === 'light';
}

/* ──────────────────────────────────────────
   MONTH PICKER
────────────────────────────────────────── */
function buildMonthPicker() {
  const body   = $('month-picker-body');
  const months = FinOS.MonthNav.range(2024);
  const active = AppState.activeMonth;

  // Group by year
  const byYear = {};
  months.forEach(m => {
    const y = m.slice(0, 4);
    if (!byYear[y]) byYear[y] = [];
    byYear[y].push(m);
  });

  let html = '';
  Object.entries(byYear).sort((a, b) => b[0] - a[0]).forEach(([year, ms]) => {
    html += `<div class="mp-year">${year}</div><div class="mp-months">`;
    ms.forEach(m => {
      const label  = new Date(m + '-01').toLocaleDateString('en-IN', { month: 'short' });
      const isAct  = m === active;
      html += `<button class="mp-month-btn ${isAct ? 'active' : ''}" data-month="${m}">${label}</button>`;
    });
    html += `</div>`;
  });

  body.innerHTML = html;

  body.querySelectorAll('.mp-month-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const m = btn.dataset.month;
      AppState.activeMonth = m;
      FinOS.Settings.setActiveMonth(m);
      updateHeaderMonth();
      closeModal('modal-month-picker');
      navigateTo(AppState.activePage);
    });
  });
}

/* ──────────────────────────────────────────
   MODAL: ADD / EDIT EXPENSE
────────────────────────────────────────── */
function openAddExpense(defaults = {}) {
  AppState.editingExpenseId = null;
  $('expense-modal-title').textContent = 'Add Expense';
  $('expense-edit-id').value           = '';

  // Default date to today
  const today = new Date().toISOString().slice(0, 10);
  $('expense-date').value        = defaults.date     || today;
  $('expense-person').value      = defaults.person   || 'Me';
  $('expense-amount').value      = defaults.amount   || '';
  $('expense-category').value    = defaults.category || 'Food';
  $('expense-description').value = defaults.desc     || '';

  populateExpenseCategorySelect();
  $('custom-category-group').style.display = 'none';
  openModal('modal-expense');
}

function openEditExpense(id) {
  const e = FinOS.Expenses.getAll().find(x => x.id === id);
  if (!e) return;
  AppState.editingExpenseId = id;
  $('expense-modal-title').textContent = 'Edit Expense';
  $('expense-edit-id').value           = id;
  $('expense-date').value              = e.date;
  $('expense-person').value            = e.person;
  $('expense-amount').value            = e.amount;
  $('expense-description').value       = e.description;
  populateExpenseCategorySelect();
  $('expense-category').value          = e.category;
  $('custom-category-group').style.display = 'none';
  openModal('modal-expense');
}

function populateExpenseCategorySelect() {
  const sel  = $('expense-category');
  const cats = FinOS.Categories.getAll();
  sel.innerHTML = cats.map(c => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join('') +
    `<option value="custom">+ Custom…</option>`;
}

function saveExpense() {
  const id     = $('expense-edit-id').value;
  const date   = $('expense-date').value;
  const person = $('expense-person').value;
  const amount = parseFloat($('expense-amount').value);
  let   category = $('expense-category').value;
  const desc   = $('expense-description').value.trim();

  if (category === 'custom') {
    const custom = $('expense-custom-category').value.trim();
    if (!custom) { showToast('Enter a category name', 'error'); return; }
    FinOS.Categories.addCustom(custom);
    category = custom;
  }

  if (!date)          { showToast('Select a date', 'error'); return; }
  if (isNaN(amount) || amount <= 0) { showToast('Enter a valid amount', 'error'); return; }

  const data = { date, month: date.slice(0, 7), person, category, amount, description: desc };

  if (id) {
    FinOS.Expenses.update(id, data);
    showToast('Expense updated');
  } else {
    FinOS.Expenses.add(data);
    showToast('Expense added');
  }

  closeModal('modal-expense');

  if (AppState.activePage === 'expenses') renderExpenses();
  if (AppState.activePage === 'home')     renderHome();
}

/* ──────────────────────────────────────────
   MODAL: ADD / EDIT GOAL
────────────────────────────────────────── */
function openAddGoal() {
  AppState.editingGoalId = null;
  $('goal-modal-title').textContent = 'Add Goal';
  $('goal-edit-id').value           = '';
  $('goal-name').value              = '';
  $('goal-target').value            = '';
  $('goal-current').value           = '';
  $('goal-date').value              = '';
  $('goal-notes').value             = '';
  openModal('modal-goal');
}

function openEditGoal(id) {
  const g = FinOS.Goals.getById(id);
  if (!g) return;
  AppState.editingGoalId = id;
  $('goal-modal-title').textContent = 'Edit Goal';
  $('goal-edit-id').value           = id;
  $('goal-name').value              = g.name;
  $('goal-target').value            = g.target;
  $('goal-current').value           = g.current;
  $('goal-date').value              = g.targetDate || '';
  $('goal-notes').value             = g.notes || '';
  openModal('modal-goal');
}

function saveGoal() {
  const id      = $('goal-edit-id').value;
  const name    = $('goal-name').value.trim();
  const target  = parseFloat($('goal-target').value);
  const current = parseFloat($('goal-current').value) || 0;
  const date    = $('goal-date').value;
  const notes   = $('goal-notes').value.trim();

  if (!name)              { showToast('Enter a goal name', 'error'); return; }
  if (isNaN(target) || target <= 0) { showToast('Enter a valid target', 'error'); return; }

  const data = { name, target, current, targetDate: date, notes };

  if (id) {
    FinOS.Goals.update(id, data);
    showToast('Goal updated');
  } else {
    FinOS.Goals.add(data);
    showToast('Goal added');
  }

  closeModal('modal-goal');
  if (AppState.activePage === 'goals') renderGoals();
  if (AppState.activePage === 'home')  renderHome();
}

/* ──────────────────────────────────────────
   MODAL: ADD / EDIT INVESTMENT
────────────────────────────────────────── */
function openAddInvestment() {
  AppState.editingInvestId = null;
  $('investment-modal-title').textContent = 'Add Investment';
  $('investment-edit-id').value           = '';
  $('investment-name').value              = '';
  $('investment-category').value          = 'Mutual Fund';
  $('investment-monthly').value           = '';
  $('investment-invested').value          = '';
  $('investment-value').value             = '';
  $('investment-notes').value             = '';
  openModal('modal-investment');
}

function openEditInvestment(id) {
  const inv = FinOS.Investments.getById(id);
  if (!inv) return;
  AppState.editingInvestId = id;
  $('investment-modal-title').textContent = 'Edit Investment';
  $('investment-edit-id').value           = id;
  $('investment-name').value              = inv.name;
  $('investment-category').value          = inv.category;
  $('investment-monthly').value           = inv.monthlyContrib || '';
  $('investment-invested').value          = inv.totalInvested;
  $('investment-value').value             = inv.currentValue;
  $('investment-notes').value             = inv.notes || '';
  openModal('modal-investment');
}

function saveInvestment() {
  const id      = $('investment-edit-id').value;
  const name    = $('investment-name').value.trim();
  const cat     = $('investment-category').value;
  const monthly = parseFloat($('investment-monthly').value) || 0;
  const invested = parseFloat($('investment-invested').value);
  const value   = parseFloat($('investment-value').value);
  const notes   = $('investment-notes').value.trim();

  if (!name) { showToast('Enter investment name', 'error'); return; }
  if (isNaN(invested) || invested < 0) { showToast('Enter total invested', 'error'); return; }
  if (isNaN(value) || value < 0) { showToast('Enter current value', 'error'); return; }

  const data = {
    name, category: cat,
    monthlyContrib: monthly,
    totalInvested:  invested,
    currentValue:   value,
    notes,
  };

  if (id) {
    FinOS.Investments.update(id, data);
    showToast('Investment updated');
  } else {
    FinOS.Investments.add(data);
    showToast('Investment added');
  }

  closeModal('modal-investment');
  if (AppState.activePage === 'investments') renderInvestments();
  if (AppState.activePage === 'home')        renderHome();
}

/* ──────────────────────────────────────────
   MODAL: EMERGENCY FUND
────────────────────────────────────────── */
function openEmergencyModal() {
  const ef = FinOS.EmergencyFund.get();
  $('ef-current').value = ef.current || '';
  $('ef-target').value  = ef.target  || '';
  $('ef-notes').value   = ef.notes   || '';
  updateEFProgress();
  renderEFHistory();
  openModal('modal-emergency');
}

function updateEFProgress() {
  const cur = parseFloat($('ef-current').value) || 0;
  const tgt = parseFloat($('ef-target').value)  || 0;
  const pct = tgt > 0 ? Math.min(100, Math.round((cur / tgt) * 100)) : 0;
  $('ef-progress-fill').style.width = `${pct}%`;
  $('ef-progress-pct').textContent  = `${pct}%`;
}

function renderEFHistory() {
  const hist = FinOS.EmergencyHistory.getAll().slice(0, 12);
  const el   = $('ef-history-list');
  if (!hist.length) { el.innerHTML = '<p style="color:var(--text-tertiary);font-size:13px;text-align:center;padding:8px">No history yet</p>'; return; }
  el.innerHTML = hist.map(h => `
    <div class="ef-history-item">
      <span class="ef-history-month">${FinOS.MonthNav.label(h.month)}</span>
      <span class="ef-history-amount">${FinOS.Fmt.currency(h.amount)}</span>
    </div>`).join('');
}

function saveEmergency() {
  const current = parseFloat($('ef-current').value) || 0;
  const target  = parseFloat($('ef-target').value)  || 0;
  const notes   = $('ef-notes').value.trim();
  FinOS.EmergencyFund.save({ current, target, notes });
  closeModal('modal-emergency');
  showToast('Emergency fund updated');
  if (AppState.activePage === 'home') renderHome();
}

/* ──────────────────────────────────────────
   MODAL: EDIT SUMMARY CARD
────────────────────────────────────────── */
function openEditSummary(field, label) {
  const s = FinOS.Summary.get();
  $('edit-summary-title').textContent = `Edit ${label}`;
  $('edit-summary-field').value       = field;
  $('edit-summary-value').value       = s[field] || '';
  $('edit-summary-notes').value       = '';
  openModal('modal-edit-summary');
}

function saveSummary() {
  const field = $('edit-summary-field').value;
  const value = parseFloat($('edit-summary-value').value) || 0;
  if (!field) return;

  if (field === 'emergencyFund') {
    const ef = FinOS.EmergencyFund.get();
    FinOS.EmergencyFund.save({ ...ef, current: value });
  } else if (field === 'totalInvestments') {
    FinOS.Summary.save({ [field]: value });
    FinOS.Summary.recompute();
  } else {
    FinOS.Summary.save({ [field]: value });
  }

  closeModal('modal-edit-summary');
  showToast('Updated');
  renderHome();
}

/* ──────────────────────────────────────────
   CONFIRM DELETE
────────────────────────────────────────── */
function confirmDelete(msg, cb) {
  $('confirm-delete-text').textContent = msg;
  AppState.pendingDeleteCb = cb;
  openModal('modal-confirm-delete');
}

/* ──────────────────────────────────────────
   UTILITY: HTML ESCAPE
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
   UTILITY: CATEGORY COLOR MAP
────────────────────────────────────────── */
const CAT_COLORS = {
  'Mutual Fund': '#7C6EF5',
  'Stocks':      '#34D399',
  'Gold':        '#FBBF24',
  'FD':          '#60A5FA',
  'PPF':         '#FB923C',
  'EPF':         '#F472B6',
  'Cash':        '#94A3B8',
};

function getCatColor(cat) {
  return CAT_COLORS[cat] || '#7C6EF5';
}

/* ──────────────────────────────────────────
   SORT POPOVER (inline in expense page)
────────────────────────────────────────── */
function toggleSortPopover() {
  let pop = $('sort-popover');
  if (pop) { pop.remove(); return; }

  pop = document.createElement('div');
  pop.id        = 'sort-popover';
  pop.className = 'sort-popover glass-card';
  pop.innerHTML = `
    <button class="sort-opt ${AppState.expenseFilter.sort === 'date-desc'    ? 'active' : ''}" data-sort="date-desc">Date (Newest first)</button>
    <button class="sort-opt ${AppState.expenseFilter.sort === 'date-asc'     ? 'active' : ''}" data-sort="date-asc">Date (Oldest first)</button>
    <button class="sort-opt ${AppState.expenseFilter.sort === 'amount-desc'  ? 'active' : ''}" data-sort="amount-desc">Amount (High → Low)</button>
    <button class="sort-opt ${AppState.expenseFilter.sort === 'amount-asc'   ? 'active' : ''}" data-sort="amount-asc">Amount (Low → High)</button>
  `;

  $('page-expenses').appendChild(pop);

  pop.querySelectorAll('.sort-opt').forEach(btn => {
    btn.addEventListener('click', () => {
      AppState.expenseFilter.sort = btn.dataset.sort;
      pop.remove();
      renderExpenses();
    });
  });

  // Close on outside click
  setTimeout(() => {
    document.addEventListener('click', function handler(e) {
      if (!pop.contains(e.target)) {
        pop.remove();
        document.removeEventListener('click', handler);
      }
    });
  }, 10);
}

/* ──────────────────────────────────────────
   EVENT BINDING
────────────────────────────────────────── */
function bindEvents() {
  // ── Bottom nav ──
  $$('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => navigateTo(btn.dataset.page));
  });

  // ── Month picker ──
  $('btn-month-picker').addEventListener('click', () => {
    buildMonthPicker();
    openModal('modal-month-picker');
  });

  // ── Close modals via data-close ──
  document.addEventListener('click', e => {
    const closer = e.target.closest('[data-close]');
    if (closer) closeModal(closer.dataset.close);
  });

  // ── Close modal on backdrop click ──
  $$('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', e => {
      if (e.target === overlay) closeAllModals();
    });
  });

  // ── Keyboard ESC to close modal ──
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeAllModals();
  });

  // ── FABs ──
  $('fab-add-expense')?.addEventListener('click', () => openAddExpense());
  $('fab-add-goal')?.addEventListener('click', () => openAddGoal());
  $('fab-add-investment')?.addEventListener('click', () => openAddInvestment());

  // ── Quick actions (home) ──
  $('qa-add-expense')?.addEventListener('click', () => { navigateTo('expenses'); setTimeout(openAddExpense, 50); });
  $('qa-add-investment')?.addEventListener('click', () => { navigateTo('investments'); setTimeout(openAddInvestment, 50); });
  $('qa-add-goal')?.addEventListener('click', () => { navigateTo('goals'); setTimeout(openAddGoal, 50); });

  // ── View all goals (home) ──
  $('btn-view-all-goals')?.addEventListener('click', () => navigateTo('goals'));

  // ── Save buttons in modals ──
  $('btn-save-expense')?.addEventListener('click', saveExpense);
  $('btn-save-goal')?.addEventListener('click', saveGoal);
  $('btn-save-investment')?.addEventListener('click', saveInvestment);
  $('btn-save-emergency')?.addEventListener('click', saveEmergency);
  $('btn-save-summary')?.addEventListener('click', saveSummary);

  // ── Confirm delete ──
  $('btn-confirm-delete')?.addEventListener('click', () => {
    if (AppState.pendingDeleteCb) {
      AppState.pendingDeleteCb();
      AppState.pendingDeleteCb = null;
    }
    closeModal('modal-confirm-delete');
  });

  // ── Edit summary cards (home) ──
  $('btn-edit-net-worth')?.addEventListener('click', () => openEditSummary('netWorth', 'Net Worth'));
  $('card-investments')?.querySelector('.card-edit-btn')?.addEventListener('click', () => openEditSummary('totalInvestments', 'Investments'));
  $('card-emergency')?.querySelector('.card-edit-btn')?.addEventListener('click', () => openEditSummary('emergencyFund', 'Emergency Fund'));
  $('card-cash')?.querySelector('.card-edit-btn')?.addEventListener('click', () => openEditSummary('cashAvailable', 'Cash Available'));
  $('card-savings')?.querySelector('.card-edit-btn')?.addEventListener('click', () => openEditSummary('monthlySavings', 'Monthly Savings'));

  // ── Expense person filter chips ──
  $('expense-person-filter')?.addEventListener('click', e => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    AppState.expenseFilter.person = btn.dataset.value;
    $('expense-person-filter').querySelectorAll('.chip').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    renderExpenses();
  });

  // ── Expense sort ──
  $('btn-sort-expenses')?.addEventListener('click', toggleSortPopover);

  // ── Goals status filter ──
  $('goals-status-filter')?.addEventListener('click', e => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    AppState.goalsFilter = btn.dataset.value;
    $('goals-status-filter').querySelectorAll('.chip').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    renderGoals();
  });

  // ── Investment category filter ──
  $('invest-category-filter')?.addEventListener('click', e => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    AppState.investFilter = btn.dataset.value;
    $('invest-category-filter').querySelectorAll('.chip').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    renderInvestments();
  });

  // ── Analytics range filter ──
  $('analytics-range-filter')?.addEventListener('click', e => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    AppState.analyticsRange = parseInt(btn.dataset.value);
    $('analytics-range-filter').querySelectorAll('.chip').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    renderAnalytics();
  });

  // ── Expense category: show custom input ──
  $('expense-category')?.addEventListener('change', e => {
    $('custom-category-group').style.display = e.target.value === 'custom' ? 'block' : 'none';
  });

  // ── EF live progress ──
  $('ef-current')?.addEventListener('input', updateEFProgress);
  $('ef-target')?.addEventListener('input', updateEFProgress);

  // ── Settings: Emergency fund ──
  $('btn-open-emergency')?.addEventListener('click', openEmergencyModal);

  // ── Settings: Theme toggle ──
  $('toggle-theme')?.addEventListener('change', e => {
    const theme = e.target.checked ? 'light' : 'dark';
    FinOS.Settings.setTheme(theme);
    document.documentElement.setAttribute('data-theme', theme);
  });

  // ── Settings: Export buttons ──
  $('btn-export-expenses')?.addEventListener('click', () => {
    if (window.FinExport) FinExport.downloadJSON(FinOS.DataIO.exportExpenses(), 'finos-expenses');
    showToast('Expenses exported');
  });
  $('btn-export-investments')?.addEventListener('click', () => {
    if (window.FinExport) FinExport.downloadJSON(FinOS.DataIO.exportInvestments(), 'finos-investments');
    showToast('Investments exported');
  });
  $('btn-export-goals')?.addEventListener('click', () => {
    if (window.FinExport) FinExport.downloadJSON(FinOS.DataIO.exportGoals(), 'finos-goals');
    showToast('Goals exported');
  });
  $('btn-export-all')?.addEventListener('click', () => {
    if (window.FinExport) FinExport.downloadJSON(FinOS.DataIO.exportAll(), 'finos-full-export');
    showToast('Full export complete');
  });

  // ── Settings: Import ──
  $('import-file-input')?.addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      try {
        const data   = JSON.parse(ev.target.result);
        const result = FinOS.DataIO.importAll(data);
        showToast(result.message, result.success ? 'success' : 'error');
        if (result.success) setTimeout(() => location.reload(), 1200);
      } catch {
        showToast('Invalid JSON file', 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  // ── Settings: Reset ──
  $('btn-reset-dashboard')?.addEventListener('click', () => {
    confirmDelete(
      'Reset ALL data? This cannot be undone.',
      () => {
        FinOS.DataIO.resetAll();
        showToast('Dashboard reset');
        setTimeout(() => location.reload(), 1000);
      }
    );
  });
}

/* ──────────────────────────────────────────
   INIT
────────────────────────────────────────── */
function init() {
  // Restore theme
  const theme = FinOS.Settings.getTheme();
  document.documentElement.setAttribute('data-theme', theme);

  // Restore active month
  AppState.activeMonth = FinOS.Settings.getActiveMonth();
  updateHeaderMonth();

  // Bind all events
  bindEvents();

  // Navigate to home
  navigateTo('home');
}

// Boot when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
