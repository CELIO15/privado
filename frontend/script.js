const STORAGE_TX_KEY = 'meu_financeiro_transactions';
const STORAGE_GOALS_KEY = 'meu_financeiro_goals';
const STORAGE_INSTALLMENTS_KEY = 'meu_financeiro_installments';
const STORAGE_HIDE_BALANCE_KEY = 'meu_financeiro_hide_balance';
const AUTH_STORAGE_KEY =
  typeof STORAGE_AUTH_KEY !== 'undefined' ? STORAGE_AUTH_KEY : 'meu_financeiro_session';
const API_BASE_URL = window.location.origin;

let transactions = [];
let goals = [];
let installmentPlans = [];
let isBalanceHidden = localStorage.getItem(STORAGE_HIDE_BALANCE_KEY) === 'true';

function saveSession(userData) {
  localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(userData));
}

function getSavedSession() {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function clearSession() {
  localStorage.removeItem(AUTH_STORAGE_KEY);
}

function loadLocalTransactions() {
  try {
    const raw = localStorage.getItem(STORAGE_TX_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

function saveTransactions() {
  localStorage.setItem(STORAGE_TX_KEY, JSON.stringify(transactions));
}

async function fetchTransactionsFromApi() {
  try {
    const response = await fetch(`${API_BASE_URL}/api/transactions`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const list = Array.isArray(data) ? data : (data.transactions || []);
    transactions = list;
    saveTransactions();
  } catch (err) {
    console.warn('API de transações indisponível, usando dados locais:', err.message);
    transactions = loadLocalTransactions();
  }
}

async function postTransactionToApi(payload) {
  const response = await fetch(`${API_BASE_URL}/api/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!response.ok) {
    const errBody = await response.json().catch(() => ({}));
    throw new Error(errBody.error || `HTTP ${response.status}`);
  }
  const result = await response.json();
  return result.data || result;
}

async function deleteTransactionOnApi(id) {
  const response = await fetch(`${API_BASE_URL}/api/transactions/${encodeURIComponent(id)}`, {
    method: 'DELETE'
  });
  if (!response.ok) {
    const errBody = await response.json().catch(() => ({}));
    throw new Error(errBody.error || `HTTP ${response.status}`);
  }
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
  const areaPath = `${linePath} L${lastPt.x.toFixed(1)} ${baselineY.toFixed(1)} L${firstPt.x.toFixed(1)} ${baselineY.toFixed(1)} Z`;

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

async function createTransactionEntry({ description, amount, date, type, category, installments = 1 }) {
  const totalInstallments = Math.max(1, Math.min(60, parseInt(installments, 10) || 1));
  const baseDate = date || new Date().toISOString().split('T')[0];
  const numericAmount = Number(amount) || 0;

  if (totalInstallments === 1) {
    const payload = {
      description,
      amount: numericAmount,
      date: baseDate,
      type,
      category,
      installments: 1
    };

    try {
      const created = await postTransactionToApi(payload);
      transactions.unshift({
        id: created?.id ?? Date.now() + Math.random(),
        description: created?.description ?? description,
        amount: Number(created?.amount ?? numericAmount),
        date: created?.date ?? baseDate,
        type: created?.type ?? type,
        category: created?.category ?? category
      });
    } catch (err) {
      console.warn('Falha ao salvar na API, salvando localmente:', err.message);
      transactions.unshift({
        id: Date.now() + Math.random(),
        description,
        amount: numericAmount,
        date: baseDate,
        type,
        category
      });
    }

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

    const txObj = {
      id: txId,
      planId,
      description: `${description} (${i + 1}/${totalInstallments})`,
      amount: currentAmount,
      date: installmentDate,
      type,
      category
    };

    transactions.unshift(txObj);

    try {
      const created = await postTransactionToApi({
        description: txObj.description,
        amount: txObj.amount,
        date: txObj.date,
        type: txObj.type,
        category: txObj.category,
        installments: totalInstallments
      });
      if (created?.id) txObj.id = created.id;
    } catch (_) {
      // mantém localmente se API falhar
    }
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

async function payNextInstallment(planId) {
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
    const newPaidTx = {
      id: `${plan.id}_paid_${plan.paidInstallments}_${Date.now()}`,
      planId: plan.id,
      description: `${plan.description} (${plan.paidInstallments}/${plan.totalInstallments} - Pago)`,
      amount: paidAmount,
      date: today,
      type: plan.type || 'expense',
      category: plan.category || 'Outros'
    };
    transactions.unshift(newPaidTx);
    try {
      await postTransactionToApi(newPaidTx);
    } catch (_) {
      // mantém localmente
    }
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
      <td><span style="display: inline-flex; align-items: center; gap: 6px;">${icon}${item.category}</span></td>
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
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-id');
      transactions = transactions.filter((t) => String(t.id) !== String(id));
      saveTransactions();
      renderTransactionsTable();
      try {
        await deleteTransactionOnApi(id);
      } catch (err) {
        console.warn('Erro ao excluir na API:', err.message);
      }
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
            ${icon}${plan.category || 'Outros'}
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
          <strong style="color: ${isFinished ? '#86efac' : '#fca5a5'};">${formatCurrency(remainingAmount, false)}</strong>
        </div>
      </div>

      ${!isFinished ? `
        <button type="button" class="btn-secondary pay-installment-btn" data-plan-id="${plan.id}" style="margin-top: 4px; padding: 7px 12px; font-size: 0.82rem;">
          Registrar pagamento da próxima parcela
        </button>
      ` : ''}
    `;

    container.appendChild(card);
  });

  container.querySelectorAll('.pay-installment-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const planId = btn.getAttribute('data-plan-id');
      payNextInstallment(planId);
    });
  });
}

async function handleScanReceiptClick() {
  console.info('[scan-receipt] clique disparado em handleScanReceiptClick');

  const input = document.getElementById('receipt-file-input');
  const file = input?.files?.[0];
  if (!file) {
    console.warn('[scan-receipt] nenhum arquivo selecionado em #receipt-file-input');
    alert('Selecione um comprovante antes de escanear.');
    return;
  }

  console.info('[scan-receipt] arquivo selecionado:', {
    name: file.name,
    type: file.type,
    size: file.size
  });

  const formData = new FormData();
  formData.append('receipt', file);

  try {
    const response = await fetch(`${API_BASE_URL}/api/scan-receipt`, {
      method: 'POST',
      body: formData
    });

    console.info('[scan-receipt] resposta HTTP:', response.status);

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`HTTP ${response.status} - ${errText}`);
    }

    const data = await response.json();
    console.info('[scan-receipt] payload retornado:', data);

    await fetchTransactionsFromApi();
    renderTransactionsTable();
  } catch (error) {
    console.error('[scan-receipt] erro no envio/processamento:', error);
    alert('Erro ao processar o comprovante. Veja os detalhes no Console.');
  }
}

function normalizeSectionKey(raw) {
  const clean = (raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  if (clean.includes('dashboard') || clean === 'inicio' || clean === 'resumo') return 'dashboard';
  if (clean.includes('lancamento') || clean.includes('transac')) return 'transactions';
  if (clean.includes('parcel')) return 'installments';
  if (clean.includes('meta')) return 'goals';
  if (clean.includes('plano')) return 'plans';
  return clean;
}

function getAllSections() {
  return Array.from(document.querySelectorAll('.app-section, [data-section], section[id$="-section"]'));
}

function resolveSectionElement(key) {
  const candidates = [
    `${key}-section`,
    `section-${key}`,
    key
  ];

  for (const id of candidates) {
    const el = document.getElementById(id);
    if (el) return el;
  }

  const byAttr = document.querySelector(`[data-section="${key}"]`);
  if (byAttr) return byAttr;

  const sections = getAllSections();
  return sections.find((sec) => {
    const secId = (sec.id || '').toLowerCase();
    const secData = (sec.getAttribute('data-section') || '').toLowerCase();
    return secId.includes(key) || secData.includes(key);
  }) || null;
}

function switchSection(targetKey) {
  const key = normalizeSectionKey(targetKey);
  if (!key) return;

  const navItems = Array.from(document.querySelectorAll('.nav-item, .sidebar-nav button, .sidebar-nav a'));
  navItems.forEach((item) => {
    const itemKey = normalizeSectionKey(
      item.getAttribute('data-section') ||
      item.getAttribute('data-target') ||
      item.getAttribute('href')?.replace('#', '') ||
      item.textContent
    );
    item.classList.toggle('active', itemKey === key);
  });

  const sections = getAllSections();
  const targetSection = resolveSectionElement(key);

  if (sections.length > 0) {
    sections.forEach((sec) => {
      if (targetSection) {
        const isMatch = sec === targetSection;
        sec.style.display = isMatch ? 'flex' : 'none';
        sec.classList.toggle('active', isMatch);
      } else {
        const secId = normalizeSectionKey(sec.id || sec.getAttribute('data-section') || '');
        const isMatch = secId === key;
        sec.style.display = isMatch ? 'flex' : 'none';
        sec.classList.toggle('active', isMatch);
      }
    });
  }

  const titleMap = {
    dashboard: 'Dashboard',
    transactions: 'Lançamentos',
    installments: 'Parcelados',
    goals: 'Metas',
    plans: 'Planos'
  };

  const topbarTitle = document.querySelector('.topbar h1');
  if (topbarTitle && titleMap[key]) {
    topbarTitle.textContent = titleMap[key];
  }

  if (key === 'dashboard' || key === 'transactions') {
    renderTransactionsTable();
  }
  if (key === 'installments') {
    renderInstallmentsSection();
  }
}

function initNavigation() {
  const navItems = Array.from(document.querySelectorAll('.nav-item, .sidebar-nav button, .sidebar-nav a'));
  navItems.forEach((item) => {
    item.addEventListener('click', (event) => {
      event.preventDefault();
      const key =
        item.getAttribute('data-section') ||
        item.getAttribute('data-target') ||
        item.getAttribute('href')?.replace('#', '') ||
        item.textContent;
      switchSection(key);
    });
  });

  const activeItem =
    navItems.find((item) => item.classList.contains('active')) || navItems[0];
  const initialKey = activeItem
    ? (
        activeItem.getAttribute('data-section') ||
        activeItem.getAttribute('data-target') ||
        activeItem.getAttribute('href')?.replace('#', '') ||
        activeItem.textContent
      )
    : 'dashboard';

  switchSection(initialKey);
}

function showMainAppScreen() {
  const appScreen = document.getElementById('app-screen');
  if (!appScreen) return;
  appScreen.style.removeProperty('display');
  if (getComputedStyle(appScreen).display === 'none') {
    appScreen.style.display = 'grid';
  }
}

function initPage() {
  loadGoals();
  loadInstallmentPlans();
  transactions = loadLocalTransactions();
  renderTransactionsTable();
  fetchTransactionsFromApi().then(() => renderTransactionsTable());

  const scanBtn = document.getElementById('scan-receipt-btn');
  if (scanBtn) {
    scanBtn.addEventListener('click', handleScanReceiptClick);
  } else {
    console.warn('[scan-receipt] botão #scan-receipt-btn não encontrado no DOM');
  }

  showMainAppScreen();
  initNavigation();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initPage);
} else {
  initPage();
}