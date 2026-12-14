const STORAGE_TX_KEY = 'meu_financeiro_transactions';
const STORAGE_GOALS_KEY = 'meu_financeiro_goals';
const STORAGE_INSTALLMENTS_KEY = 'meu_financeiro_installments';
const STORAGE_HIDE_BALANCE_KEY = 'meu_financeiro_hide_balance';
const STORAGE_FIXED_INCOME_KEY = 'meu_financeiro_fixed_income';
const AUTH_STORAGE_KEY =
  typeof STORAGE_AUTH_KEY !== 'undefined' ? STORAGE_AUTH_KEY : 'meu_financeiro_session';
const API_BASE_URL = window.location.origin;

let transactions = [];
let goals = [];
let installmentPlans = [];
let isBalanceHidden = localStorage.getItem(STORAGE_HIDE_BALANCE_KEY) === 'true';
let fixedMonthlyIncome = loadFixedMonthlyIncome();

let speechRecognitionInstance = null;
let isRecordingVoice = false;
let lastRecognizedVoiceText = '';
let isScanningReceipt = false;

function normalizeTextForMatch(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function inferTransactionCategory({ description = '', rawText = '', providedCategory = '', type = 'expense' } = {}) {
  const combined = normalizeTextForMatch(`${description} ${rawText}`);
  const providedNorm = normalizeTextForMatch(providedCategory);

  if (type === 'income') {
    if (/\b(?:salario|holerite|pagamento|pro labore|pro-labore|adiantamento)\b/.test(combined)) {
      return 'Salário';
    }
    if (providedCategory && providedNorm !== 'outros' && providedNorm !== 'pet' && providedNorm !== 'pets') {
      return providedCategory;
    }
    return 'Salário';
  }

  if (type === 'investment') {
    return 'Investimentos';
  }

  const rules = [
    {
      category: 'Alimentação',
      pattern: /\b(?:supermercado|hipermercado|minimercado|mercadinho|mercado|atacadao|atacadista|assai|carrefour|extra|pao de acucar|dia|tpanema|hortifruti|sacolao|feira|acougue|peixaria|padaria|panificadora|confeitaria|restaurante|lanchonete|pizzaria|hamburgueria|sorveteria|cafeteria|cafe|almoco|jantar|refeicao|marmita|ifood|rappi|bebidas|comida|alimentacao)\b/
    },
    {
      category: 'Moradia',
      pattern: /\b(?:construcao|materiais de construcao|material de construcao|deposito|madeireira|telhado|telha|telhas|cimento|argamassa|tijolo|bloco|areia|pedra|brita|ferragens|ferragem|parafuso|tinta|tintas|pintura|piso|porcelanato|revestimento|hidraulica|encanamento|cano|tubo|registro|torneira|eletrica|fio|cabo|disjuntor|tomada|lampada|reforma|obra|alvenaria|serralheria|vidracaria|leroy|telhanorte|cec|sodimac|obramax|dicico|aluguel|condominio|iptu|energia|luz|enel|cpfl|agua|sabesp|gas|internet|moradia)\b/
    },
    {
      category: 'Veículo',
      pattern: /\b(?:posto|combustivel|gasolina|etanol|alcool|diesel|gnv|abastecimento|ipiranga|shell|br|petrobras|ale|oficina|mecanica|mecanico|auto pecas|autopecas|pneu|borracharia|troca de oleo|estacionamento|pedagio|sem parar|veloe|uber|99|taxi|transporte|veiculo|carro|moto)\b/
    },
    {
      category: 'Saúde',
      pattern: /\b(?:farmacia|drogaria|droga raia|drogasil|pague menos|panvel|ultrafarma|remedio|medicamento|hospital|clinica|medico|consulta|exame|laboratorio|dentista|odontologia|otica|plano de saude|convenio|saude)\b/
    },
    {
      category: 'Pet',
      pattern: /\b(?:pet\s?shop|petshop|petz|cobasi|racao|veterinario|veterinaria|clinica vet|banho e tosa|petisco|areia higienica|antipulgas)\b/
    }
  ];

  for (const rule of rules) {
    if (rule.pattern.test(combined)) {
      return rule.category;
    }
  }

  const validCategories = ['Alimentação', 'Moradia', 'Veículo', 'Saúde', 'Pet', 'Salário', 'Investimentos', 'Outros'];
  if (providedCategory && providedNorm !== 'pet' && providedNorm !== 'pets') {
    const matchedValid = validCategories.find(
      (cat) => normalizeTextForMatch(cat) === providedNorm
    );
    if (matchedValid) return matchedValid;
  }

  return 'Outros';
}

function loadFixedMonthlyIncome() {
  try {
    const raw = localStorage.getItem(STORAGE_FIXED_INCOME_KEY);
    if (!raw) return 0;
    const parsed = parseNumberValue(raw);
    return parsed > 0 ? parsed : 0;
  } catch (e) {
    return 0;
  }
}

function saveFixedMonthlyIncome(value) {
  const numeric = Math.max(0, parseNumberValue(value));
  fixedMonthlyIncome = numeric;
  localStorage.setItem(STORAGE_FIXED_INCOME_KEY, String(numeric));
  return fixedMonthlyIncome;
}

function formatFixedIncomeDisplayText() {
  if (isBalanceHidden) {
    return 'R$ ••••••';
  }
  return fixedMonthlyIncome > 0
    ? formatCurrency(fixedMonthlyIncome, false)
    : 'Não definida (padrão R$ 1.000,00)';
}

function ensureFixedIncomeControl() {
  const alertCardEl = document.getElementById('monthly-budget-alert');
  if (!alertCardEl) return null;

  let container = alertCardEl.querySelector('[data-fixed-income-box="true"]');
  if (!container) {
    container = document.createElement('div');
    container.setAttribute('data-fixed-income-box', 'true');
    container.style.marginTop = '10px';
    container.style.paddingTop = '10px';
    container.style.borderTop = '1px solid rgba(147, 197, 253, 0.16)';
    container.style.display = 'flex';
    container.style.flexDirection = 'column';
    container.style.gap = '6px';

    container.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
        <span style="font-size: 0.84rem; color: var(--text-secondary);">
          Receita fixa mensal: <strong data-fixed-income-display="true" style="color: var(--text-primary); font-size: 1.08rem;"></strong>
        </span>
        <button type="button" class="btn-secondary" data-toggle-fixed-income="true" style="padding: 4px 10px; font-size: 0.78rem;">
          Configurar receita fixa
        </button>
      </div>
      <div data-fixed-income-editor="true" style="display: none; gap: 6px; align-items: center; margin-top: 4px;">
        <input
          type="text"
          inputmode="decimal"
          id="fixed-income-input"
          placeholder="Ex: 3500,00"
          style="flex: 1; min-width: 120px; padding: 6px 10px; font-size: 0.86rem; border-radius: 8px; border: 1px solid var(--border); background: var(--bg-input, rgba(15, 23, 42, 0.7)); color: var(--text-primary);"
        />
        <button type="button" class="btn-primary" data-save-fixed-income="true" style="padding: 6px 12px; font-size: 0.8rem;">
          Salvar
        </button>
      </div>
    `;

    alertCardEl.appendChild(container);

    const toggleBtn = container.querySelector('[data-toggle-fixed-income="true"]');
    const editor = container.querySelector('[data-fixed-income-editor="true"]');
    const input = container.querySelector('#fixed-income-input');
    const saveBtn = container.querySelector('[data-save-fixed-income="true"]');

    toggleBtn.addEventListener('click', () => {
      const isOpen = editor.style.display === 'flex';
      editor.style.display = isOpen ? 'none' : 'flex';
      if (!isOpen) {
        input.value = fixedMonthlyIncome > 0 ? String(fixedMonthlyIncome).replace('.', ',') : '';
        input.focus();
      }
    });

    const handleSaveFixed = () => {
      saveFixedMonthlyIncome(input.value);
      editor.style.display = 'none';
      renderTransactionsTable();
    };

    saveBtn.addEventListener('click', handleSaveFixed);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleSaveFixed();
      }
    });
  }

  const displayEl = container.querySelector('[data-fixed-income-display="true"]');
  if (displayEl) {
    displayEl.textContent = formatFixedIncomeDisplayText();
  }

  return container;
}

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

function renderGoalsSection() {
  const container = document.getElementById('goals-list');
  if (!container) return;

  container.innerHTML = '';

  if (!Array.isArray(goals) || goals.length === 0) {
    container.innerHTML = `
      <p style="color: var(--text-muted); font-size: 0.9rem;">
        Nenhuma meta cadastrada ainda.
      </p>
    `;
    return;
  }

  goals.forEach((goal) => {
    const current = Number(goal.currentAmount) || 0;
    const target = Math.max(1, Number(goal.targetAmount) || 1);
    const pct = Math.min(100, Math.max(0, (current / target) * 100));

    const card = document.createElement('div');
    card.className = 'summary-card';
    card.style.gap = '8px';
    card.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
        <strong style="font-size: 0.98rem;">${goal.name || goal.title || 'Meta'}</strong>
        <span style="font-size: 0.8rem; color: var(--text-secondary);">${pct.toFixed(0)}%</span>
      </div>
      <div style="font-size: 0.85rem; color: var(--text-secondary);">
        ${formatCurrency(current, false)} de ${formatCurrency(target, false)}
      </div>
      <div style="width: 100%; height: 8px; border-radius: 999px; background: rgba(147, 197, 253, 0.16); overflow: hidden;">
        <div style="width: ${pct.toFixed(1)}%; height: 100%; background: var(--accent);"></div>
      </div>
    `;
    container.appendChild(card);
  });
}

function initGoalsForm() {
  const form =
    document.getElementById('goal-form') ||
    document.querySelector('.goal-form') ||
    document.querySelector('#goals-section form');

  if (!form) return;

  form.addEventListener('submit', (e) => {
    e.preventDefault();

    const nameInput =
      document.getElementById('goal-name') ||
      document.getElementById('goal-title') ||
      form.querySelector('input[type="text"]');
    const targetInput =
      document.getElementById('goal-target') ||
      document.getElementById('goal-amount') ||
      form.querySelectorAll('input[type="number"]')[0];
    const currentInput =
      document.getElementById('goal-current') ||
      form.querySelectorAll('input[type="number"]')[1];

    const name = (nameInput?.value || '').trim();
    const targetAmount = parseNumberValue(targetInput?.value);
    const currentAmount = parseNumberValue(currentInput?.value);

    if (!name || targetAmount <= 0) {
      alert('Informe o nome da meta e um valor alvo maior que zero.');
      return;
    }

    goals.unshift({
      id: `goal_${Date.now()}`,
      name,
      targetAmount,
      currentAmount
    });

    saveGoals();
    renderGoalsSection();
    form.reset();
  });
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
    'Pets': '🐾',
    'Transporte': '🚗',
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
  btn.title = isBalanceHidden ? 'Mostrar saldo e receita fixa' : 'Ocultar saldo e receita fixa';
}

function initBalanceToggle() {
  const btn = document.getElementById('toggle-balance-btn');
  updateToggleBalanceButton();
  if (!btn) return;

  btn.addEventListener('click', () => {
    isBalanceHidden = !isBalanceHidden;
    localStorage.setItem(STORAGE_HIDE_BALANCE_KEY, String(isBalanceHidden));
    updateToggleBalanceButton();
    renderTransactionsTable();
  });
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
    const card =
      targetHeading.closest('.summary-card, .card, section, article, [class*="box"], [class*="panel"]') ||
      targetHeading.parentElement;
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

  const displayPoints =
    rawPoints.length === 0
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
    const x =
      displayPoints.length === 1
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
  const statusSubtitle =
    rawPoints.length === 0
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
  ensureFixedIncomeControl();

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

  const baseMonthly =
    fixedMonthlyIncome > 0
      ? fixedMonthlyIncome
      : monthlyIncome > 0
        ? monthlyIncome
        : 1000;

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
    const currentAmount =
      i === 0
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

function deleteInstallmentPlan(planId) {
  installmentPlans = installmentPlans.filter((p) => String(p.id) !== String(planId));
  transactions = transactions.filter((t) => String(t.planId) !== String(planId));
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

function initDateFilters() {
  const startInput = document.getElementById('filter-start-date');
  const endInput = document.getElementById('filter-end-date');

  [startInput, endInput].forEach((input) => {
    if (!input) return;
    syncDateHasValueAttr(input);
    input.addEventListener('change', () => {
      syncDateHasValueAttr(input);
      renderTransactionsTable();
    });
    input.addEventListener('input', () => {
      syncDateHasValueAttr(input);
    });
  });

  const clearBtn =
    document.getElementById('clear-filter-btn') ||
    document.getElementById('reset-filters-btn');
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      if (startInput) {
        startInput.value = '';
        syncDateHasValueAttr(startInput);
      }
      if (endInput) {
        endInput.value = '';
        syncDateHasValueAttr(endInput);
      }
      renderTransactionsTable();
    });
  }
}

function syncDateHasValueAttr(dateInput) {
  if (!dateInput) return;
  if (dateInput.value) {
    dateInput.setAttribute('data-has-value', 'true');
  } else {
    dateInput.removeAttribute('data-has-value');
  }
}

function parseNumberValue(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (!raw) return 0;
  const cleaned = String(raw)
    .replace(/[^\d,.-]/g, '')
    .trim();
  if (!cleaned) return 0;

  if (cleaned.includes(',') && cleaned.includes('.')) {
    const normalized = cleaned.replace(/\./g, '').replace(',', '.');
    const n = parseFloat(normalized);
    return Number.isFinite(n) ? n : 0;
  }

  if (cleaned.includes(',')) {
    const normalized = cleaned.replace(',', '.');
    const n = parseFloat(normalized);
    return Number.isFinite(n) ? n : 0;
  }

  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function normalizeExtractedDate(rawDate) {
  const str = String(rawDate || '').trim();
  if (!str) return new Date().toISOString().split('T')[0];

  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const year = parseInt(str.slice(0, 4), 10);
    if (year >= 2000 && year <= 2099) return str;
  }

  const brMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (brMatch) {
    const day = brMatch[1].padStart(2, '0');
    const month = brMatch[2].padStart(2, '0');
    const year = parseInt(brMatch[3], 10);
    if (year >= 2000 && year <= 2099) {
      return `${year}-${month}-${day}`;
    }
  }

  return new Date().toISOString().split('T')[0];
}

function findTransactionForm() {
  const byId =
    document.getElementById('transaction-form') ||
    document.getElementById('new-transaction-form') ||
    document.getElementById('lancamento-form');
  if (byId) return byId;

  const forms = Array.from(document.querySelectorAll('form'));
  return (
    forms.find((f) => {
      const hasDesc = Boolean(
        f.querySelector('#description, #tx-description, [name="description"]')
      );
      const hasAmount = Boolean(
        f.querySelector('#amount, #value, #tx-amount, [name="amount"], [name="value"]')
      );
      return hasDesc || hasAmount;
    }) ||
    forms[0] ||
    null
  );
}

function readTransactionFormValues(form) {
  const descEl =
    document.getElementById('description') ||
    document.getElementById('tx-description') ||
    form?.querySelector('[name="description"], input[type="text"]');

  const amountEl =
    document.getElementById('amount') ||
    document.getElementById('value') ||
    document.getElementById('tx-amount') ||
    form?.querySelector('[name="amount"], [name="value"], input[type="number"]');

  const dateEl =
    document.getElementById('date') ||
    document.getElementById('tx-date') ||
    form?.querySelector('[name="date"], input[type="date"]');

  const typeEl =
    document.getElementById('type') ||
    document.getElementById('tx-type') ||
    form?.querySelector('[name="type"], select[id*="type"], select[name*="type"]');

  const categoryEl =
    document.getElementById('category') ||
    document.getElementById('tx-category') ||
    form?.querySelector('[name="category"], select[id*="category"], select[name*="category"]');

  const installmentsEl =
    document.getElementById('installments') ||
    document.getElementById('tx-installments') ||
    form?.querySelector('[name="installments"], input[id*="installment"], input[name*="installment"]');

  const description = (descEl?.value || '').trim();
  const amount = parseNumberValue(amountEl?.value);
  const date = (dateEl?.value || '').trim();

  let rawType = (typeEl?.value || 'expense').toLowerCase().trim();
  if (rawType.includes('entrada') || rawType === 'income' || rawType === 'receita') {
    rawType = 'income';
  } else if (rawType.includes('invest')) {
    rawType = 'investment';
  } else {
    rawType = 'expense';
  }

  const category = (categoryEl?.value || 'Outros').trim() || 'Outros';
  const installments = Math.max(1, parseInt(installmentsEl?.value || '1', 10) || 1);

  return {
    description,
    amount,
    date,
    type: rawType,
    category,
    installments,
    elements: { descEl, amountEl, dateEl, typeEl, categoryEl, installmentsEl }
  };
}

function resetTransactionFormFields(form, elements) {
  if (form && typeof form.reset === 'function') {
    form.reset();
  }

  if (elements?.descEl) {
    elements.descEl.value = '';
    elements.descEl.dispatchEvent(new Event('input', { bubbles: true }));
    elements.descEl.dispatchEvent(new Event('change', { bubbles: true }));
  }
  if (elements?.amountEl) {
    elements.amountEl.value = '';
    elements.amountEl.dispatchEvent(new Event('input', { bubbles: true }));
    elements.amountEl.dispatchEvent(new Event('change', { bubbles: true }));
  }
  if (elements?.dateEl) {
    elements.dateEl.value = new Date().toISOString().split('T')[0];
    syncDateHasValueAttr(elements.dateEl);
    elements.dateEl.dispatchEvent(new Event('change', { bubbles: true }));
  }
  if (elements?.typeEl && elements.typeEl.options?.length > 0) {
    const expenseOpt = Array.from(elements.typeEl.options).find((opt) => {
      const v = (opt.value || '').toLowerCase();
      const t = (opt.textContent || '').toLowerCase();
      return v.includes('expense') || t.includes('saida') || t.includes('saída') || t.includes('despesa');
    });
    elements.typeEl.value = expenseOpt ? expenseOpt.value : elements.typeEl.options[0].value;
    elements.typeEl.dispatchEvent(new Event('change', { bubbles: true }));
  }
  if (elements?.categoryEl && elements.categoryEl.options?.length > 0) {
    const outrosOpt = Array.from(elements.categoryEl.options).find((opt) =>
      (opt.value || opt.textContent || '').toLowerCase().includes('outros')
    );
    elements.categoryEl.value = outrosOpt ? outrosOpt.value : elements.categoryEl.options[0].value;
    elements.categoryEl.dispatchEvent(new Event('change', { bubbles: true }));
  }
  if (elements?.installmentsEl) {
    elements.installmentsEl.value = '1';
    elements.installmentsEl.dispatchEvent(new Event('change', { bubbles: true }));
  }

  const receiptInput = findReceiptFileInput();
  if (receiptInput) {
    receiptInput.value = '';
  }
}

function initTransactionForm() {
  const form = findTransactionForm();
  const dateEl =
    document.getElementById('date') ||
    document.getElementById('tx-date') ||
    form?.querySelector('input[type="date"]');

  if (dateEl) {
    if (!dateEl.value) {
      dateEl.value = new Date().toISOString().split('T')[0];
    }
    syncDateHasValueAttr(dateEl);
    dateEl.addEventListener('change', () => syncDateHasValueAttr(dateEl));
    dateEl.addEventListener('input', () => syncDateHasValueAttr(dateEl));
  }

  if (!form) return;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const { description, amount, date, type, category, installments, elements } =
      readTransactionFormValues(form);

    if (!description) {
      alert('Preencha a descrição do lançamento.');
      elements.descEl?.focus();
      return;
    }

    if (!amount || amount <= 0) {
      alert('Informe um valor maior que zero.');
      elements.amountEl?.focus();
      return;
    }

    const finalDate = date || new Date().toISOString().split('T')[0];

    await createTransactionEntry({
      description,
      amount,
      date: finalDate,
      type,
      category,
      installments
    });

    renderTransactionsTable();
    resetTransactionFormFields(form, elements);
  });
}

function parseVoiceCommand(transcript) {
  const raw = (transcript || '').trim();
  const lower = normalizeTextForMatch(raw);

  let type = 'expense';
  if (
    lower.includes('entrada') ||
    lower.includes('recebi') ||
    lower.includes('salario') ||
    lower.includes('receita')
  ) {
    type = 'income';
  } else if (lower.includes('investi') || lower.includes('investimento')) {
    type = 'investment';
  }

  let amount = 0;
  const currencyMatch = lower.match(/(?:r\$\s*)?(\d+(?:[.,]\d{1,2})?)/);
  if (currencyMatch) {
    amount = parseNumberValue(currencyMatch[1]);
  }

  let installments = 1;
  const instMatch = lower.match(/(\d{1,2})\s*(?:x|vezes|parcelas?)/);
  if (instMatch) {
    installments = Math.max(1, Math.min(60, parseInt(instMatch[1], 10) || 1));
  }

  let description = raw
    .replace(/r\$\s*\d+(?:[.,]\d{1,2})?/gi, '')
    .replace(/\b\d+(?:[.,]\d{1,2})?\s*(?:reais|real)?\b/gi, '')
    .replace(/\b\d+\s*(?:x|vezes|parcelas?)\b/gi, '')
    .replace(/\b(?:gastei|paguei|comprei|recebi|entrada|saida|despesa|investimento|de|no|na|com)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const category = inferTransactionCategory({
    description,
    rawText: raw,
    type
  });

  if (!description) {
    description = category !== 'Outros' ? category : 'Lançamento por voz';
  }

  return {
    description,
    amount,
    date: new Date().toISOString().split('T')[0],
    type,
    category,
    installments
  };
}

function setVoiceStatus(message, isListening = false) {
  const statusEl =
    document.getElementById('voice-status') ||
    document.querySelector('.voice-status-inline');
  if (statusEl) {
    statusEl.textContent = message;
  }