const STORAGE_AUTH_KEY = 'meu_financeiro_session';
const STORAGE_TX_KEY = 'meu_financeiro_transactions';
const STORAGE_GOALS_KEY = 'meu_financeiro_goals';
const STORAGE_INSTALLMENTS_KEY = 'meu_financeiro_installments';
const STORAGE_HIDE_BALANCE_KEY = 'meu_financeiro_hide_balance';

let transactions = [];
let goals = [];
let installmentPlans = [];
let isBalanceHidden = localStorage.getItem(STORAGE_HIDE_BALANCE_KEY) === 'true';

function saveSession(userData) {
  localStorage.setItem(STORAGE_AUTH_KEY, JSON.stringify(userData));
}

function getSavedSession() {
  try {
    const raw = localStorage.getItem(STORAGE_AUTH_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function clearSession() {
  localStorage.removeItem(STORAGE_AUTH_KEY);
}

function loadTransactions() {
  try {
    const raw = localStorage.getItem(STORAGE_TX_KEY);
    transactions = raw ? JSON.parse(raw) : [];
  } catch (e) {
    transactions = [];
  }
}

function saveTransactions() {
  localStorage.setItem(STORAGE_TX_KEY, JSON.stringify(transactions));
}

function loadGoals() {
  try {
    const raw = localStorage.getItem(STORAGE_GOALS_KEY);
    goals = raw ? JSON.parse(raw) : [];
  } catch (e) {
    goals = [];
  }
}

function saveGoals() {
  localStorage.setItem(STORAGE_GOALS_KEY, JSON.stringify(goals));
}

function loadInstallmentPlans() {
  try {
    const raw = localStorage.getItem(STORAGE_INSTALLMENTS_KEY);
    installmentPlans = raw ? JSON.parse(raw) : [];
  } catch (e) {
    installmentPlans = [];
  }
}

function saveInstallmentPlans() {
  localStorage.setItem(STORAGE_INSTALLMENTS_KEY, JSON.stringify(installmentPlans));
}

function formatCurrency(value, respectPrivacy = false) {
  if (respectPrivacy && isBalanceHidden) {
    return 'R$ ••••••';
  }
  return Number(value || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  });
}

function formatDateBr(isoDate) {
  if (!isoDate) return '-';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function addMonthsToIsoDate(isoDate, monthsToAdd) {
  const parts = (isoDate || new Date().toISOString().split('T')[0]).split('-').map(Number);
  const year = parts[0];
  const monthIndex = parts[1] - 1;
  const day = parts[2];

  const targetDate = new Date(year, monthIndex + monthsToAdd, 1);
  const lastDayOfTargetMonth = new Date(
    targetDate.getFullYear(),
    targetDate.getMonth() + 1,
    0
  ).getDate();
  targetDate.setDate(Math.min(day, lastDayOfTargetMonth));

  const y = targetDate.getFullYear();
  const m = String(targetDate.getMonth() + 1).padStart(2, '0');
  const d = String(targetDate.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getCategoryIcon(category) {
  const icons = {
    'Alimentação': '🍽️',
    'Moradia': '🏠',
    'Veículo': '🚗',
    'Saúde': '❤️',
    'Pet': '🐾',
    'Salário': '💼',
    'Investimentos': '📈',
    'Outros': '📌'
  };
  return icons[category] || '📌';
}

function updateToggleBalanceButton() {
  const btn = document.getElementById('toggle-balance-btn');
  if (!btn) return;
  btn.textContent = isBalanceHidden ? '🙈' : '👁️';
  btn.title = isBalanceHidden ? 'Mostrar saldo' : 'Ocultar saldo';
}

function getCurrentMonthPrefix() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function findBalanceEvolutionContainer() {
  const directIds = [
    'evolucao-saldo-chart',
    'balance-evolution-chart',
    'balance-chart',
    'evolution-chart',
    'saldo-evolution-container'
  ];

  for (const id of directIds) {
    const el = document.getElementById(id);
    if (el) return el;
  }

  const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, strong, span, p, div, label'));
  const targetHeading = headings.find((el) => {
    if (el.querySelector && el.querySelector('h1, h2, h3, h4, strong, span, p')) return false;
    const text = (el.textContent || '').trim().toLowerCase();
    return text === 'evolução do saldo (r$)' || text === 'evolução do saldo';
  });

  if (targetHeading) {
    const card = targetHeading.closest('.summary-card, .card, section, article, [class*="box"], [class*="panel"]') || targetHeading.parentElement;
    if (card) {
      let host = card.querySelector('[data-balance-evolution-host="true"]');
      if (!host) {
        host = document.createElement('div');
        host.setAttribute('data-balance-evolution-host', 'true');
        host.style.width = '100%';
        host.style.minHeight = '195px';
        host.style.marginTop = '10px';
        targetHeading.insertAdjacentElement('afterend', host);
      }
      return host;
    }
  }

  return null;
}

function getBalanceEvolutionSeries(list = transactions) {
  const sorted = [...list].sort((a, b) => {
    const dateA = a.date || '';
    const dateB = b.date || '';
    if (dateA !== dateB) return dateA.localeCompare(dateB);
    return Number(a.id || 0) - Number(b.id || 0);
  });

  let runningBalance = 0;
  const points = [];

  sorted.forEach((item, index) => {
    const val = Number(item.amount) || 0;
    if (item.type === 'income') runningBalance += val;
    else if (item.type === 'expense' || item.type === 'investment') runningBalance -= val;

    points.push({
      label: item.date ? formatDateBr(item.date) : `#${index + 1}`,
      description: item.description || 'Lançamento',
      balance: Number(runningBalance.toFixed(2))
    });
  });

  return points;
}

function renderBalanceEvolutionChart(list = transactions) {
  const container = findBalanceEvolutionContainer();
  if (!container) return;

  const rawPoints = getBalanceEvolutionSeries(list);

  const displayPoints = rawPoints.length === 0
    ? [
        { label: 'Início', description: 'Saldo inicial', balance: 0 },
        { label: 'Atual', description: 'Sem movimentações', balance: 0 }
      ]
    : rawPoints.length === 1
      ? [{ label: 'Início', description: 'Saldo inicial', balance: 0 }, rawPoints[0]]
      : rawPoints;

  const svgWidth = 520;
  const svgHeight = 165;
  const padLeft = 18;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 24;

  const values = displayPoints.map((p) => p.balance);
  const maxVal = Math.max(...values);
  const minVal = Math.min(...values);
  const range = maxVal - minVal || 1;

  const coords = displayPoints.map((pt, idx) => {
    const usableW = svgWidth - padLeft - padRight;
    const usableH = svgHeight - padTop - padBottom;
    const x = displayPoints.length === 1
      ? svgWidth / 2
      : padLeft + (idx / (displayPoints.length - 1)) * usableW;
    const norm = maxVal === minVal ? 0.5 : (pt.balance - minVal) / range;
    const y = padTop + (1 - norm) * usableH;
    return { ...pt, x, y };
  });

  const linePath = coords
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');

  const baselineY = svgHeight - padBottom;
  const firstPt = coords[0];
  const lastPt = coords[coords.length - 1];
  const areaPath = `${linePath} L ${lastPt.x.toFixed(1)} ${baselineY.toFixed(1)} L ${firstPt.x.toFixed(1)} ${baselineY.toFixed(1)} Z`;

  const circlesSvg = coords
    .map((pt) => {
      const formattedVal = formatCurrency(pt.balance, true);
      const titleText = `${pt.label} - ${pt.description}: ${formattedVal}`;
      return `
        <circle
          cx="${pt.x.toFixed(1)}"
          cy="${pt.y.toFixed(1)}"
          r="4.2"
          fill="#60a5fa"
          stroke="#050f21"
          stroke-width="2"
        >
          <title>${titleText}</title>
        </circle>
      `;
    })
    .join('');

  const latestBalanceFormatted = formatCurrency(lastPt.balance, true);
  const statusSubtitle = rawPoints.length === 0
    ? 'Aguardando lançamentos para traçar histórico'
    : `${rawPoints.length} registro(s) no período`;

  container.innerHTML = `
    <div style="background: linear-gradient(135deg, #050f21 0%, #091e42 52%, #0f3470 100%); border: 1px solid rgba(96, 165, 250, 0.35); border-radius: 14px; padding: 14px 16px; box-shadow: 0 10px 24px rgba(3, 10, 24, 0.45);">
      <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 6px;">
        <span style="font-size: 0.78rem; letter-spacing: 0.04em; text-transform: uppercase; color: #93c5fd; font-weight: 600;">
          Curva de Saldo · ${statusSubtitle}
        </span>
        <strong style="font-size: 0.98rem; color: #eff6ff;">
          ${latestBalanceFormatted}
        </strong>
      </div>

      <svg
        viewBox="0 0 ${svgWidth} ${svgHeight}"
        style="width: 100%; height: 155px; display: block;"
        role="img"
        aria-label="Gráfico de evolução do saldo"
      >
        <defs>
          <linearGradient id="darkBlueAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#3b82f6" stop-opacity="0.68" />
            <stop offset="55%" stop-color="#1d4ed8" stop-opacity="0.30" />
            <stop offset="100%" stop-color="#050f21" stop-opacity="0.04" />
          </linearGradient>
          <linearGradient id="darkBlueLineGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#60a5fa" />
            <stop offset="100%" stop-color="#bfdbfe" />
          </linearGradient>
        </defs>

        <line
          x1="${padLeft}"
          y1="${baselineY}"
          x2="${svgWidth - padRight}"
          y2="${baselineY}"
          stroke="rgba(147, 197, 253, 0.25)"
          stroke-width="1"
          stroke-dasharray="4 4"
        />

        <path d="${areaPath}" fill="url(#darkBlueAreaGrad)" />
        <path
          d="${linePath}"
          fill="none"
          stroke="url(#darkBlueLineGrad)"
          stroke-width="2.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
        ${circlesSvg}
      </svg>

      <div style="display: flex; justify-content: space-between; font-size: 0.74rem; color: #93c5fd; margin-top: 4px;">
        <span>${firstPt.label}</span>
        <span>${lastPt.label}</span>
      </div>
    </div>
  `;
}

function updateMonthlyBudget(listForSummary) {
  const barEl = document.getElementById('monthly-consumption-bar');
  const labelEl = document.getElementById('monthly-consumption-label');
  const messageEl = document.getElementById('monthly-alert-message');
  const alertCardEl = document.getElementById('monthly-budget-alert');

  if (!barEl || !labelEl || !messageEl || !alertCardEl) return;

  const startDate = document.getElementById('filter-start-date')?.value || '';
  const endDate = document.getElementById('filter-end-date')?.value || '';
  const hasCustomFilter = Boolean(startDate || endDate);

  const monthPrefix = getCurrentMonthPrefix();
  const targetList = hasCustomFilter
    ? listForSummary
    : transactions.filter((t) => !t.date || t.date.startsWith(monthPrefix));

  let monthlyIncome = 0;
  let monthlyExpense = 0;

  targetList.forEach((item) => {
    const val = Number(item.amount) || 0;
    if (item.type === 'income') monthlyIncome += val;
    else if (item.type === 'expense') monthlyExpense += val;
  });

  const baseMonthly = monthlyIncome > 0 ? monthlyIncome : 1000;
  const rawPct = baseMonthly > 0 ? (monthlyExpense / baseMonthly) * 100 : 0;
  const clampedPct = Math.min(Math.max(rawPct, 0), 100);

  barEl.style.width = `${clampedPct.toFixed(1)}%`;
  barEl.style.background = 'linear-gradient(90deg, #ef4444, #991b1b)';
  labelEl.textContent = `${rawPct.toFixed(0)}% da renda mensal`;

  if (monthlyExpense === 0) {
    alertCardEl.style.borderColor = 'var(--border)';
    messageEl.style.color = 'var(--text-secondary)';
    messageEl.textContent = 'Nenhuma despesa registrada no mês atual.';
  } else if (rawPct > 30) {
    alertCardEl.style.borderColor = 'rgba(239, 68, 68, 0.65)';
    messageEl.style.color = '#fecaca';
    messageEl.textContent = `⚠️ Atenção! Suas despesas do mês atingiram ${rawPct.toFixed(0)}% da sua renda mensal (acima de 30%).`;
  } else {
    alertCardEl.style.borderColor = 'rgba(239, 68, 68, 0.35)';
    messageEl.style.color = '#fca5a5';
    messageEl.textContent = `Consumo mensal controlado: ${rawPct.toFixed(0)}% da renda mensal utilizada.`;
  }
}

function updateSummaryCards(list = transactions) {
  let income = 0;
  let expense = 0;
  let investment = 0;

  list.forEach((item) => {
    const val = Number(item.amount) || 0;
    if (item.type === 'income') income += val;
    else if (item.type === 'expense') expense += val;
    else if (item.type === 'investment') investment += val;
  });

  const balance = income - expense - investment;

  const balanceEl = document.getElementById('balance-value');
  const incomeEl = document.getElementById('income-value');
  const expenseEl = document.getElementById('expense-value');
  const investmentEl = document.getElementById('investment-value');

  if (balanceEl) balanceEl.textContent = formatCurrency(balance, true);
  if (incomeEl) incomeEl.textContent = formatCurrency(income, false);
  if (expenseEl) expenseEl.textContent = formatCurrency(expense, false);
  if (investmentEl) investmentEl.textContent = formatCurrency(investment, false);

  updateToggleBalanceButton();
  updateMonthlyBudget(list);
  renderBalanceEvolutionChart(list);
}

function createTransactionEntry({ description, amount, date, type, category, installments = 1 }) {
  const totalInstallments = Math.max(1, Math.min(60, parseInt(installments, 10) || 1));
  const baseDate = date || new Date().toISOString().split('T')[0];
  const numericAmount = Number(amount) || 0;

  if (totalInstallments === 1) {
    transactions.unshift({
      id: Date.now() + Math.random(),
      description,
      amount: numericAmount,
      date: baseDate,
      type,
      category
    });
    saveTransactions();
    return;
  }

  const planId = `plan_${Date.now()}`;
  const baseInstallmentValue = Math.floor((numericAmount / totalInstallments) * 100) / 100;
  const remainder = Number((numericAmount - baseInstallmentValue * totalInstallments).toFixed(2));

  const generatedInstallments = [];

  for (let i = 0; i < totalInstallments; i += 1) {
    const installmentDate = addMonthsToIsoDate(baseDate, i);
    const currentAmount = i === 0
      ? Number((baseInstallmentValue + remainder).toFixed(2))
      : baseInstallmentValue;

    const txId = `${planId}_${i + 1}`;
    generatedInstallments.push({
      id: txId,
      number: i + 1,
      amount: currentAmount,
      date: installmentDate,
      paid: false
    });

    transactions.unshift({
      id: txId,
      planId,
      description: `${description} (${i + 1}/${totalInstallments})`,
      amount: currentAmount,
      date: installmentDate,
      type,
      category
    });
  }

  installmentPlans.unshift({
    id: planId,
    description,
    totalAmount: numericAmount,
    totalInstallments,
    monthlyAmount: Number((numericAmount / totalInstallments).toFixed(2)),
    paidInstallments: 0,
    startDate: baseDate,
    category,
    type,
    installmentsList: generatedInstallments
  });

  saveTransactions();
  saveInstallmentPlans();
}

function payNextInstallment(planId) {
  const plan = installmentPlans.find((p) => p.id === planId);
  if (!plan) return;

  const currentPaid = Number(plan.paidInstallments || 0);
  if (currentPaid >= plan.totalInstallments) return;

  const list = Array.isArray(plan.installmentsList) ? plan.installmentsList : [];
  const nextItem = list.find((item) => !item.paid);
  const paidAmount = nextItem ? Number(nextItem.amount) : Number(plan.monthlyAmount);

  if (nextItem) {
    nextItem.paid = true;
    nextItem.paidAt = new Date().toISOString().split('T')[0];
  }

  plan.paidInstallments = currentPaid + 1;

  const today = new Date().toISOString().split('T')[0];
  const existingTx = transactions.find((t) => String(t.id) === String(nextItem?.id));
  if (existingTx) {
    existingTx.date = today;
    existingTx.description = `${plan.description} (${plan.paidInstallments}/${plan.totalInstallments} - Pago)`;
  } else {
    transactions.unshift({
      id: `${plan.id}_paid_${plan.paidInstallments}_${Date.now()}`,
      planId: plan.id,
      description: `${plan.description} (${plan.paidInstallments}/${plan.totalInstallments} - Pago)`,
      amount: paidAmount,
      date: today,
      type: plan.type || 'expense',
      category: plan.category || 'Outros'
    });
  }

  saveInstallmentPlans();
  saveTransactions();
  renderTransactionsTable();
}

function getFilteredTransactions() {
  const startDate = document.getElementById('filter-start-date')?.value || '';
  const endDate = document.getElementById('filter-end-date')?.value || '';

  return transactions.filter((item) => {
    if (!item.date) return true;
    if (startDate && item.date < startDate) return false;
    if (endDate && item.date > endDate) return false;
    return true;
  });
}

function renderTransactionsTable() {
  const tbody = document.getElementById('transactions-tbody');
  const filtered = getFilteredTransactions();

  updateSummaryCards(filtered);
  renderInstallmentsSection();

  if (!tbody) return;
  tbody.innerHTML = '';

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" style="text-align: center; color: var(--text-muted);">
          Nenhum lançamento encontrado.
        </td>
      </tr>
    `;
    return;
  }

  const typeLabels = {
    income: 'Entrada',
    expense: 'Saída',
    investment: 'Investimento'
  };

  filtered.forEach((item) => {
    const icon = getCategoryIcon(item.category);
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${formatDateBr(item.date)}</td>
      <td>${item.description}</td>
      <td><span style="display: inline-flex; align-items: center; gap: 6px;">${icon} ${item.category}</span></td>
      <td>${typeLabels[item.type] || item.type}</td>
      <td>${formatCurrency(item.amount, false)}</td>
      <td class="no-print">
        <button type="button" class="btn-secondary delete-tx-btn" data-id="${item.id}" style="padding: 5px 10px; font-size: 0.8rem;">
          Excluir
        </button>
      </td>
    `;
    tbody.appendChild(tr);
  });

  tbody.querySelectorAll('.delete-tx-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      transactions = transactions.filter((t) => String(t.id) !== String(id));
      saveTransactions();
      renderTransactionsTable();
    });
  });
}

function getPlanRemainingInfo(plan) {
  const totalInstallments = Number(plan.totalInstallments) || 1;
  const paidCount = Math.min(totalInstallments, Math.max(0, Number(plan.paidInstallments) || 0));
  const remainingInstallments = Math.max(0, totalInstallments - paidCount);

  let remainingAmount = 0;
  if (Array.isArray(plan.installmentsList) && plan.installmentsList.length > 0) {
    remainingAmount = plan.installmentsList
      .filter((item) => !item.paid)
      .reduce((acc, item) => acc + (Number(item.amount) || 0), 0);
  } else {
    remainingAmount = remainingInstallments * (Number(plan.monthlyAmount) || 0);
  }

  return {
    paidCount,
    remainingInstallments,
    remainingAmount: Number(remainingAmount.toFixed(2))
  };
}

function renderInstallmentsSection() {
  const container = document.getElementById('installments-list');
  if (!container) return;

  container.innerHTML = '';

  if (installmentPlans.length === 0) {
    container.innerHTML = `
      <p style="color: var(--text-muted); font-size: 0.9rem;">
        Nenhuma compra parcelada cadastrada ainda.
      </p>
    `;
    return;
  }

  installmentPlans.forEach((plan) => {
    const { remainingInstallments, remainingAmount } = getPlanRemainingInfo(plan);
    const icon = getCategoryIcon(plan.category);
    const isFinished = remainingInstallments === 0;

    const card = document.createElement('div');
    card.className = 'summary-card';
    card.style.gap = '10px';
    card.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
        <div>
          <span style="display: inline-flex; align-items: center; gap: 6px; color: var(--text-secondary); font-size: 0.8rem;">
            ${icon} ${plan.category || 'Outros'}
          </span>
          <strong style="display: block; font-size: 1rem; margin-top: 2px;">${plan.description}</strong>
        </div>
        <span style="padding: 3px 8px; border-radius: 999px; font-size: 0.75rem; font-weight: 600; background: ${isFinished ? 'rgba(34, 197, 94, 0.16)' : 'rgba(59, 130, 246, 0.16)'}; color: ${isFinished ? '#86efac' : '#93c5fd'};">
          ${plan.totalInstallments}x
        </span>
      </div>

      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; padding-top: 6px; border-top: 1px solid var(--border); font-size: 0.85rem;">
        <div>
          <span style="color: var(--text-muted); display: block; font-size: 0.75rem;">VALOR TOTAL</span>
          <strong>${formatCurrency(plan.totalAmount, false)}</strong>
        </div>
        <div>
          <span style="color: var(--text-muted); display: block; font-size: 0.75rem;">VALOR DA PARCELA</span>
          <strong>${formatCurrency(plan.monthlyAmount, false)}</strong>
        </div>
        <div>
          <span style="color: var(--text-muted); display: block; font-size: 0.75rem;">PARCELAS RESTANTES</span>
          <strong>${isFinished ? '0 restantes (Quitado)' : `${remainingInstallments} de ${plan.totalInstallments}`}</strong>
        </div>
        <div>
          <span style="color: var(--text-muted); display: block; font-size: 0.75rem;">VALOR QUE RESTA</span>
          <strong style="color: ${isFinished ? '#86efac' : '#fca5a5'};">
            ${formatCurrency(remainingAmount, false)}
          </strong>
        </div>
      </div>

      <div style="display: flex; gap: 8px; margin-top: 4px;" class="no-print">
        <button
          type="button"
          class="btn-primary pay-installment-btn"
          data-plan-id="${plan.id}"
          style="flex: 1; padding: 8px 10px; font-size: 0.82rem; ${isFinished ? 'opacity: 0.55; cursor: not-allowed;' : ''}"
          ${isFinished ? 'disabled' : ''}
        >
          ${isFinished ? 'Quitado ✓' : 'Pagar 1 Parcela'}
        </button>
        <button
          type="button"
          class="btn-secondary delete-plan-btn"
          data-plan-id="${plan.id}"
          style="padding: 8px 10px; font-size: 0.82rem;"
        >
          Excluir
        </button>
      </div>
    `;
    container.appendChild(card);
  });

  container.querySelectorAll('.pay-installment-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const planId = btn.getAttribute('data-plan-id');
      payNextInstallment(planId);
    });
  });

  container.querySelectorAll('.delete-plan-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const planId = btn.getAttribute('data-plan-id');
      installmentPlans = installmentPlans.filter((p) => p.id !== planId);
      transactions = transactions.filter((t) => t.planId !== planId);
      saveInstallmentPlans();
      saveTransactions();
      renderTransactionsTable();
    });
  });
}

function addAmountToGoal(goalId, extraAmount) {
  const numericExtra = Number(extraAmount);
  if (Number.isNaN(numericExtra) || numericExtra <= 0) return;

  const goal = goals.find((g) => String(g.id) === String(goalId));
  if (!goal) return;

  goal.accumulated = Number(((Number(goal.accumulated) || 0) + numericExtra).toFixed(2));
  saveGoals();
  renderGoalsList();
}

function renderGoalsList() {
  const container = document.getElementById('goals-list');
  if (!container) return;

  container.innerHTML = '';

  if (goals.length === 0) {
    container.innerHTML = `<p style="color: var(--text-muted); font-size: 0.9rem;">Nenhuma meta cadastrada ainda.</p>`;
    return;
  }

  goals.forEach((goal) => {
    const target = Math.max(0.01, Number(goal.target) || 0);
    const accumulated = Math.max(0, Number(goal.accumulated) || 0);
    const remaining = Math.max(0, Number((target - accumulated).toFixed(2)));
    const rawPct = (accumulated / target) * 100;
    const progressPct = Math.min(100, Math.max(0, rawPct));
    const isCompleted = accumulated >= target;

    const card = document.createElement('div');
    card.className = 'summary-card';
    card.style.gap = '10px';
    card.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
        <span>🎯 META</span>
        <button type="button" class="btn-secondary delete-goal-btn" data-id="${goal.id}" style="padding: 4px 8px; font-size: 0.75rem;">Excluir</button>
      </div>

      <strong style="font-size: 1rem;">${goal.title}</strong>

      <div>
        <div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.82rem; margin-bottom: 6px;">
          <span style="color: var(--text-secondary);">Evolução da meta</span>
          <strong style="color: ${isCompleted ? '#86efac' : '#93c5fd'};">${rawPct.toFixed(0)}%</strong>
        </div>
        <div style="position: relative; width: 100%; height: 12px; background: rgba(255, 255, 255, 0.08); border-radius: 999px; overflow: hidden;">
          <div style="width: ${progressPct.toFixed(1)}%; height: 100%; background: linear-gradient(90deg, #3b82f6 0%, #8b5cf6 55%, #ec4899 100%); border-radius: 999px; transition: width 0.35s ease;"></div>
        </div>
      </div>

      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; font-size: 0.82rem; padding-top: 4px; border-top: 1px solid var(--border);">
        <div>
          <span style="color: var(--text-muted); display: block; font-size: 0.72rem;">ACUMULADO</span>
          <strong>${formatCurrency(accumulated, false)}</strong>
        </div>
        <div>
          <span style="color: var(--text-muted); display: block; font-size: 0.72rem;">FALTA PARA A META</span>
          <strong style="color: ${isCompleted ? '#86efac' : '#fca5a5'};">
            ${isCompleted ? 'Meta atingida ✓' : formatCurrency(remaining, false)}
          </strong>
        </div>
      </div>

      <span style="color: var(--investment); font-size: 0.85rem;">
        Linha da meta (Alvo): ${formatCurrency(goal.target, false)}
      </span>

      <div style="display: flex; gap: 6px; margin-top: 2px;" class="no-print">
        <input
          type="number"
          step="0.01"
          min="0.01"
          placeholder="Valor (R$)"
          class="goal-add-input"
          data-id="${goal.id}"
          style="flex: 1; min-width: 0; padding: 6px 8px; font-size: 0.82rem;"
        />
        <button
          type="button"
          class="btn-primary add-goal-value-btn"
          data-id="${goal.id}"
          style="padding: 6px 10px; font-size: 0.82rem; white-space: nowrap;"
        >
          + Guardar
        </button>
      </div>
    `;
    container.appendChild(card);
  });

  container.querySelectorAll('.add-goal-value-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      const input = container.querySelector(`.goal-add-input[data-id="${id}"]`);
      const val = parseFloat(input?.value || '0');
      if (Number.isNaN(val) || val <= 0) return;
      addAmountToGoal(id, val);
    });
  });

  container.querySelectorAll('.delete-goal-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      goals = goals.filter((g) => String(g.id) !== String(id));
      saveGoals();
      renderGoalsList();
    });
  });
}

function showAppScreen() {
  const authScreen = document.getElementById('auth-screen');
  const appScreen = document.getElementById('app-screen');
  if (authScreen) authScreen.style.display = 'none';
  if (appScreen) appScreen.style.display = 'grid';
  renderTransactionsTable();
  renderGoalsList();
}

function showAuthScreen() {
  const authScreen = document.getElementById('auth-screen');
  const appScreen = document.getElementById('app-screen');
  const loginForm = document.getElementById('login-form');
  const registerForm = document.getElementById('register-form');

  if (appScreen) appScreen.style.display = 'none';
  if (authScreen) authScreen.style.display = 'flex';
  if (loginForm) loginForm.style.display = 'block';
  if (registerForm) registerForm.style.display = 'none';
}

function syncDateInputs() {
  document.querySelectorAll('input[type="date"]').forEach((input) => {
    const sync = () => {
      if (input.value) {
        input.setAttribute('data-has-value', 'true');
      } else {
        input.removeAttribute('data-has-value');
      }
    };
    sync();
    input.addEventListener('input', sync);
    input.addEventListener('change', sync);
  });
}

function detectCategoryFromText(text) {
  const lower = text.toLowerCase();
  if (lower.includes('pet') || lower.includes('cachorro') || lower.includes('gato') || lower.includes('ração') || lower.includes('veterinário')) {
    return 'Pet';
  }
  if (lower.includes('mercado') || lower.includes('lanche') || lower.includes('restaurante') || lower.includes('comida') || lower.includes('almoço') || lower.includes('jantar')) {
    return 'Alimentação';
  }
  if (lower.includes('aluguel') || lower.includes('casa') || lower.includes('obra') || lower.includes('luz') || lower.includes('água') || lower.includes('internet') || lower.includes('condomínio')) {
    return 'Moradia';
  }
  if (lower.includes('gasolina') || lower.includes('combustível') || lower.includes('carro') || lower.includes('uber') || lower.includes('estacionamento') || lower.includes('oficina')) {
    return 'Veículo';
  }
  if (lower.includes('farmácia') || lower.includes('médico') || lower.includes('remédio') || lower.includes('exame') || lower.includes('consulta')) {
    return 'Saúde';
  }
  if (lower.includes('salário') || lower.includes('pagamento') || lower.includes('recebi')) {
    return 'Salário';
  }
  if (lower.includes('investimento') || lower.includes('poupança') || lower.includes('ação') || lower.includes('tesouro')) {
    return 'Investimentos';
  }
  return 'Outros';
}

function parseVoiceCommand(text) {
  const lower = text.toLowerCase();
  let installments = 1;

  const installmentMatch =
    lower.match(/(?:em\s+|parcelado\s+em\s+|dividido\s+em\s+)?(\d{1,2})\s*(?:vezes|parcelas|x)\b/) ||
    lower.match(/parcelado\s+em\s+(\d{1,2})\b/);

  let textWithoutInstallment = text;
  if (installmentMatch) {
    installments = Math.max(1, Math.min(60, parseInt(installmentMatch[1], 10) || 1));
    textWithoutInstallment = text.replace(new RegExp(installmentMatch[0], 'i'), ' ');
  }

  const normalized = textWithoutInstallment.replace(/\./g, '').replace(',', '.');
  const amountMatch = normalized.match(/(\d+(?:\.\d{1,2})?)/);
  const amount = amountMatch ? parseFloat(amountMatch[1]) : 0;

  return {
    amount,
    installments,
    category: detectCategoryFromText(text)
  };
}

function initVoiceRecorder() {
  const startBtn = document.getElementById('start-record-btn');
  const statusEl = document.getElementById('voice-status');
  const wavesEl = document.getElementById('voice-waves');
  const resultBox = document.getElementById('voice-result');

  if (resultBox) resultBox.style.display = 'none';
  if (!startBtn) return;

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition && statusEl) {
    statusEl.textContent = 'Reconhecimento de voz não suportado neste navegador.';
  }

  let isListening = false;
  let recognition = null;
  let lastTranscript = '';

  const resetUi = () => {
    isListening = false;
    startBtn.setAttribute('aria-pressed', 'false');
    if (wavesEl) wavesEl.classList.remove('active');
  };

  const startListening = () => {
    const RecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!RecognitionCtor) {
      if (statusEl) statusEl.textContent = 'Reconhecimento de voz não suportado neste navegador.';
      return;
    }

    if (isListening) return;

    try {
      recognition = new RecognitionCtor();
      recognition.lang = 'pt-BR';
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        isListening = true;
        lastTranscript = '';
        startBtn.setAttribute('aria-pressed', 'true');
        if (statusEl) statusEl.textContent = 'Ouvindo... Segure o botão e fale.';
        if (wavesEl) wavesEl.classList.add('active');
        if (resultBox) resultBox.style.display = 'none';
      };

      recognition.onresult = (event) => {
        const results = event.results;
        if (results && results.length > 0) {
          const latest = results[results.length - 1];
          if (latest && latest[0]) {
            lastTranscript = latest[0].transcript || '';
          }
        }
      };

      recognition.onerror = (event) => {
        resetUi();
        recognition = null;
        if (!statusEl) return;

        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          statusEl.textContent = 'Permissão de microfone negada.';
        } else if (event.error === 'no-speech') {
          statusEl.textContent = 'Nenhuma fala detectada. Tente novamente.';
        } else if (event.error !== 'aborted') {
          statusEl.textContent = 'Não foi possível capturar o áudio. Tente novamente.';
        }
      };

      recognition.onend = () => {
        const wasListening = isListening;
        const cleanText = lastTranscript.trim();
        resetUi();
        recognition = null;
        lastTranscript = '';

        if (!wasListening && !cleanText) return;

        if (cleanText) {
          const parsed = parseVoiceCommand(cleanText);
          const today = new Date().toISOString().split('T')[0];
          const isIncome = parsed.category === 'Salário';

          createTransactionEntry({
            description: cleanText,
            amount: parsed.amount,
            date: today,
            type: isIncome ? 'income' : 'expense',
            category: parsed.category,
            installments: parsed.installments
          });

          renderTransactionsTable();
          syncDateInputs();

          if (statusEl) {
            if (parsed.installments > 1) {
              const perMonth = formatCurrency(parsed.amount / parsed.installments, false);
              statusEl.textContent = `Parcelado em ${parsed.installments}x de ${perMonth}: "${cleanText}"`;
            } else {
              statusEl.textContent = `Adicionado automaticamente: "${cleanText}"`;
            }
          }
        } else if (statusEl) {
          statusEl.textContent = 'Microfone pronto.';
        }
      };

      recognition.start();
    } catch (err) {
      resetUi();
      recognition = null;
      if (statusEl) statusEl.textContent = 'Não foi possível iniciar o microfone.';
    }
  };

  const stopListening = () => {
    if (!isListening || !recognition) return;
    try {
      recognition.stop();
    } catch (err) {
      resetUi();
    }
  };

  startBtn.addEventListener('touchstart', (e) => {
    e.preventDefault();
    startListening();
  }, { passive: false });

  startBtn.addEventListener('touchend', (e) => {
    e.preventDefault();
    stopListening();
  }, { passive: false });

  startBtn.addEventListener('touchcancel', () => {
    stopListening();
  });

  startBtn.addEventListener('mousedown', startListening);
  startBtn.addEventListener('mouseup', stopListening);
}

function setupEventListeners() {
  const showRegisterBtn = document.getElementById('show-register-btn');
  const showLoginBtn = document.getElementById('show-login-btn');
  const loginForm = document.getElementById('login-form');
  const registerForm = document.getElementById('register-form');
  const logoutBtn = document.getElementById('logout-btn');

  if (showRegisterBtn && showLoginBtn && loginForm && registerForm) {
    showRegisterBtn.addEventListener('click', () => {
      loginForm.style.display = 'none';
      registerForm.style.display = 'block';
    });

    showLoginBtn.addEventListener('click', () => {
      registerForm.style.display = 'none';
      loginForm.style.display = 'block';
    });
  }

  if (loginForm) {
    loginForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const email = document.getElementById('login-email')?.value || '';
      saveSession({ email, loggedAt: Date.now() });
      showAppScreen();
    });
  }

  if (registerForm) {
    registerForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('reg-name')?.value || '';
      const email = document.getElementById('reg-email')?.value || '';
      saveSession({ name, email, loggedAt: Date.now() });
      showAppScreen();
    });
  }

  if (logoutBtn) {
    logoutBtn.addEventListener('click', () => {
      clearSession();
      showAuthScreen();
    });
  }

  const toggleBalanceBtn = document.getElementById('toggle-balance-btn');
  if (toggleBalanceBtn) {
    toggleBalanceBtn.addEventListener('click', () => {
      isBalanceHidden = !isBalanceHidden;
      localStorage.setItem(STORAGE_HIDE_BALANCE_KEY, String(isBalanceHidden));
      renderTransactionsTable();
    });
  }

  const navItems = document.querySelectorAll('.nav-item');
  navItems.forEach((item) => {
    item.addEventListener('click', () => {
      navItems.forEach((nav) => nav.classList.remove('active'));
      item.classList.add('active');

      const targetId = item.getAttribute('data-section');
      document.querySelectorAll('.app-section').forEach((sec) => {
        sec.style.display = 'none';
      });

      const targetSec = document.getElementById(targetId);
      if (targetSec) targetSec.style.display = 'flex';
    });
  });

  const txForm = document.getElementById('transaction-form');
  if (txForm) {
    txForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const description = document.getElementById('description')?.value.trim() || '';
      const amount = parseFloat(document.getElementById('amount')?.value || '0');
      const date = document.getElementById('date')?.value || '';
      const type = document.getElementById('type')?.value || 'expense';
      const category = document.getElementById('category')?.value || 'Outros';
      const installments = parseInt(document.getElementById('installments')?.value || '1', 10) || 1;

      if (!description || Number.isNaN(amount)) return;

      createTransactionEntry({
        description,
        amount,
        date,
        type,
        category,
        installments
      });

      renderTransactionsTable();
      txForm.reset();
      syncDateInputs();
    });
  }

  const goalForm = document.getElementById('goal-form');
  if (goalForm) {
    goalForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = document.getElementById('goal-title')?.value.trim() || '';
      const target = parseFloat(document.getElementById('goal-target')?.value || '0');

      if (!title || Number.isNaN(target) || target <= 0) return;

      goals.unshift({
        id: Date.now(),
        title,
        target,
        accumulated: 0
      });

      saveGoals();
      renderGoalsList();
      goalForm.reset();
    });
  }

  const filterStart = document.getElementById('filter-start-date');
  const filterEnd = document.getElementById('filter-end-date');
  const clearFilterBtn = document.getElementById('clear-filter-btn');
  const printReportBtn = document.getElementById('print-report-btn');

  if (filterStart) filterStart.addEventListener('change', renderTransactionsTable);
  if (filterEnd) filterEnd.addEventListener('change', renderTransactionsTable);

  if (clearFilterBtn) {
    clearFilterBtn.addEventListener('click', () => {
      if (filterStart) filterStart.value = '';
      if (filterEnd) filterEnd.value = '';
      syncDateInputs();
      renderTransactionsTable();
    });
  }

  if (printReportBtn) {
    printReportBtn.addEventListener('click', () => {
      window.print();
    });
  }

  const copyPixBtn = document.getElementById('copy-pix-btn');
  const pixInput = document.getElementById('pix-key-input');
  if (copyPixBtn && pixInput) {
    copyPixBtn.addEventListener('click', () => {
      pixInput.select();
      navigator.clipboard?.writeText(pixInput.value).catch(() => {});
    });
  }

  initVoiceRecorder();
  syncDateInputs();
}

document.addEventListener('DOMContentLoaded', () => {
  loadTransactions();
  loadGoals();
  loadInstallmentPlans();
  setupEventListeners();

  const savedSession = getSavedSession();
  if (savedSession) {
    showAppScreen();
  } else {
    showAuthScreen();
  }
});