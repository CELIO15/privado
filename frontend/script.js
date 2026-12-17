(function () {
  console.log('[Meu Financeiro] script.js carregado com sucesso.');

  const VOICE_PROMPT_MESSAGE = 'Toque no microfone e lance por voz';
  const DEFAULT_MONTHLY_LIMIT = 3000;

  const STORAGE_KEYS = {
    session: 'mf_session_v1',
    transactions: 'mf_transactions_v1',
    goals: 'mf_goals_v1',
    subscription: 'mf_subscription_v1',
    hideBalance: 'mf_hide_balance_v1',
    monthlyLimit: 'mf_monthly_limit_v1'
  };

  const memoryStorage = new Map();

  let state = {
    session: null,
    transactions: [],
    goals: [],
    subscription: null,
    hideBalance: false,
    monthlyLimit: DEFAULT_MONTHLY_LIMIT,
    activeSection: 'dashboard-section',
    filterStartDate: '',
    filterEndDate: '',
    isRecording: false
  };

  function safeStorageGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (_) {
      return memoryStorage.has(key) ? memoryStorage.get(key) : null;
    }
  }

  function safeStorageSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (_) {
      memoryStorage.set(key, value);
    }
  }

  function safeStorageRemove(key) {
    try {
      window.localStorage.removeItem(key);
    } catch (_) {
      memoryStorage.delete(key);
    }
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatBRL(value) {
    const num = Number(value) || 0;
    return num.toLocaleString('pt-BR', {
      style: 'currency',
      currency: 'BRL'
    });
  }

  function parseCurrencyInput(rawValue) {
    if (typeof rawValue === 'number') {
      return Number.isFinite(rawValue) ? rawValue : 0;
    }
    if (!rawValue) return 0;

    let cleaned = String(rawValue)
      .replace(/R\$/gi, '')
      .replace(/\s+/g, '')
      .trim();

    if (!cleaned) return 0;

    if (cleaned.includes(',') && cleaned.includes('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else if (cleaned.includes(',')) {
      cleaned = cleaned.replace(',', '.');
    }

    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function formatDateBR(isoDate) {
    if (!isoDate) return '-';
    const parts = String(isoDate).slice(0, 10).split('-');
    if (parts.length !== 3) return isoDate;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }

  function todayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function addMonthsISO(isoDate, monthsToAdd) {
    const base = String(isoDate || todayISO()).slice(0, 10);
    const parts = base.split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) {
      return todayISO();
    }
    const [year, month, day] = parts;
    const targetMonthIndex = (month - 1) + Number(monthsToAdd || 0);
    const targetYear = year + Math.floor(targetMonthIndex / 12);
    const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
    const lastDayOfMonth = new Date(targetYear, normalizedMonth + 1, 0).getDate();
    const clampedDay = Math.min(day, lastDayOfMonth);

    const mm = String(normalizedMonth + 1).padStart(2, '0');
    const dd = String(clampedDay).padStart(2, '0');
    return `${targetYear}-${mm}-${dd}`;
  }

  function getEffectiveMonthlyLimit() {
    const customLimit = Number(state.monthlyLimit);
    if (Number.isFinite(customLimit) && customLimit > 0) {
      return customLimit;
    }
    const monthlyGoal = state.goals.find((g) => Number(g.target) > 0);
    if (monthlyGoal && Number(monthlyGoal.target) > 0) {
      return Number(monthlyGoal.target);
    }
    return DEFAULT_MONTHLY_LIMIT;
  }

  function setMonthlyLimitValue(newLimit) {
    const parsed = parseCurrencyInput(newLimit);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return false;
    }
    state.monthlyLimit = parsed;
    saveState();
    renderDashboard();
    return true;
  }

  function promptEditMonthlyLimit() {
    const currentLimit = getEffectiveMonthlyLimit();
    const typed = window.prompt(
      'Informe o valor do seu limite/receita mensal (ex.: 1500, 3000, 5000, 10000):',
      String(currentLimit)
    );
    if (typed === null) return;
    if (!setMonthlyLimitValue(typed)) {
      alert('Informe um valor maior que zero.');
    }
  }

  function loadState() {
    try {
      const rawSession = safeStorageGet(STORAGE_KEYS.session);
      const rawTx = safeStorageGet(STORAGE_KEYS.transactions);
      const rawGoals = safeStorageGet(STORAGE_KEYS.goals);
      const rawSub = safeStorageGet(STORAGE_KEYS.subscription);
      const rawHide = safeStorageGet(STORAGE_KEYS.hideBalance);
      const rawLimit = safeStorageGet(STORAGE_KEYS.monthlyLimit);

      state.session = rawSession ? JSON.parse(rawSession) : null;
      state.transactions = rawTx ? JSON.parse(rawTx) : [];
      state.goals = rawGoals ? JSON.parse(rawGoals) : [];
      state.subscription = rawSub ? JSON.parse(rawSub) : null;
      state.hideBalance = rawHide === 'true';

      const parsedLimit = rawLimit !== null ? Number(rawLimit) : NaN;
      if (Number.isFinite(parsedLimit) && parsedLimit > 0) {
        state.monthlyLimit = parsedLimit;
      } else {
        const monthlyGoal = Array.isArray(state.goals)
          ? state.goals.find((g) => Number(g.target) > 0)
          : null;
        state.monthlyLimit =
          monthlyGoal && Number(monthlyGoal.target) > 0
            ? Number(monthlyGoal.target)
            : DEFAULT_MONTHLY_LIMIT;
      }

      if (!Array.isArray(state.transactions)) state.transactions = [];
      if (!Array.isArray(state.goals)) state.goals = [];
    } catch (err) {
      console.error('Erro ao carregar dados locais:', err);
      state.transactions = [];
      state.goals = [];
      state.monthlyLimit = DEFAULT_MONTHLY_LIMIT;
    }
  }

  function saveState() {
    try {
      if (state.session) {
        safeStorageSet(STORAGE_KEYS.session, JSON.stringify(state.session));
      } else {
        safeStorageRemove(STORAGE_KEYS.session);
      }
      safeStorageSet(STORAGE_KEYS.transactions, JSON.stringify(state.transactions));
      safeStorageSet(STORAGE_KEYS.goals, JSON.stringify(state.goals));
      if (state.subscription) {
        safeStorageSet(STORAGE_KEYS.subscription, JSON.stringify(state.subscription));
      } else {
        safeStorageRemove(STORAGE_KEYS.subscription);
      }
      safeStorageSet(STORAGE_KEYS.hideBalance, String(state.hideBalance));
      safeStorageSet(STORAGE_KEYS.monthlyLimit, String(getEffectiveMonthlyLimit()));
    } catch (err) {
      console.error('Erro ao salvar dados locais:', err);
    }
  }

  function notifyUser(message) {
    const statusEl =
      document.getElementById('voice-status') ||
      document.getElementById('scan-status') ||
      document.getElementById('receipt-status');
    if (statusEl) {
      statusEl.textContent = message;
    }
    console.log('[Meu Financeiro]:', message);
  }

  function resetVoicePrompt() {
    notifyUser(VOICE_PROMPT_MESSAGE);
  }

  function showSection(sectionId) {
    if (!sectionId) return;
    state.activeSection = sectionId;
    const sections = document.querySelectorAll('.app-section');
    sections.forEach((sec) => {
      const isTarget = sec.id === sectionId;
      sec.classList.toggle('active', isTarget);
      sec.classList.toggle('hidden', !isTarget);
      sec.style.display = isTarget ? (sec.id === 'dashboard-section' ? 'flex' : 'block') : 'none';
    });

    const navItems = document.querySelectorAll('.nav-item[data-section]');
    navItems.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.section === sectionId);
    });

    if (sectionId === 'installments-section') {
      renderInstallments();
    } else if (sectionId === 'transactions-section') {
      renderTransactions();
    } else if (sectionId === 'goals-section') {
      renderGoals();
    } else if (sectionId === 'plans-section') {
      renderSubscriptionBanner();
    }
  }

  function renderAuthVisibility() {
    const authScreen = document.getElementById('auth-screen');
    const appScreen = document.getElementById('app-screen');
    if (authScreen) {
      authScreen.classList.add('hidden');
      authScreen.classList.remove('active');
      authScreen.style.display = 'none';
    }
    if (appScreen) {
      appScreen.classList.remove('hidden');
      appScreen.classList.add('active');
      appScreen.style.display = 'flex';
    }
  }

  function computeSummary() {
    let income = 0;
    let expense = 0;
    let investment = 0;

    for (const tx of state.transactions) {
      if (tx.type === 'expense' && tx.isPaid) continue;
      const amount = Number(tx.amount) || 0;
      if (tx.type === 'income') income += amount;
      else if (tx.type === 'investment') investment += amount;
      else expense += amount;
    }

    const balance = income - expense - investment;
    return { balance, income, expense, investment };
  }

  function ensureMonthlyLimitEditableUI(labelEl, msgEl) {
    const targets = [labelEl, msgEl].filter(Boolean);
    targets.forEach((el) => {
      if (!el.dataset.limitEditBound) {
        el.dataset.limitEditBound = '1';
        el.style.cursor = 'pointer';
        el.title = 'Clique para editar o limite mensal';
        el.addEventListener('click', () => {
          promptEditMonthlyLimit();
        });
      }
    });

    const hostContainer = (labelEl && labelEl.parentElement) || (msgEl && msgEl.parentElement);
    if (hostContainer && !hostContainer.querySelector('[data-action="edit-monthly-limit"]')) {
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.dataset.action = 'edit-monthly-limit';
      editBtn.textContent = 'Editar limite';
      editBtn.title = 'Definir seu limite/receita mensal';
      editBtn.style.cssText =
        'margin-left: 8px; padding: 2px 8px; font-size: 0.75rem; border-radius: 6px; border: 1px solid rgba(255,255,255,0.2); background: rgba(59,130,246,0.18); color: inherit; cursor: pointer;';
      editBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        promptEditMonthlyLimit();
      });
      if (labelEl && labelEl.parentElement === hostContainer) {
        labelEl.insertAdjacentElement('afterend', editBtn);
      } else {
        hostContainer.appendChild(editBtn);
      }
    }
  }

  function renderDashboard() {
    const { balance, income, expense, investment } = computeSummary();

    const balanceEl = document.getElementById('balance-value');
    const incomeEl = document.getElementById('income-value');
    const expenseEl = document.getElementById('expense-value');
    const investmentEl = document.getElementById('investment-value');

    if (balanceEl) balanceEl.textContent = state.hideBalance ? '••••••' : formatBRL(balance);
    if (incomeEl) incomeEl.textContent = state.hideBalance ? '••••••' : formatBRL(income);
    if (expenseEl) expenseEl.textContent = state.hideBalance ? '••••••' : formatBRL(expense);
    if (investmentEl) investmentEl.textContent = state.hideBalance ? '••••••' : formatBRL(investment);

    const limit = getEffectiveMonthlyLimit();
    const pct = limit > 0 ? Math.min(100, Math.round((expense / limit) * 100)) : 0;

    const labelEl = document.getElementById('monthly-consumption-label');
    const barEl = document.getElementById('monthly-consumption-bar');
    const msgEl = document.getElementById('monthly-alert-message');

    ensureMonthlyLimitEditableUI(labelEl, msgEl);

    if (labelEl) labelEl.textContent = `${pct}% do limite (${formatBRL(limit)})`;
    if (barEl) barEl.style.width = `${pct}%`;
    if (msgEl) {
      msgEl.textContent = `Saídas atuais: ${formatBRL(expense)} de ${formatBRL(limit)} de referência mensal (clique para editar).`;
    }

    renderBalanceChart();
  }

  function getHideBalanceButton() {
    return (
      document.getElementById('toggle-balance-btn') ||
      document.getElementById('toggle-hide-balance') ||
      document.querySelector('[data-action="toggle-balance"]')
    );
  }

  function toggleHideBalanceVisual(buttonEl) {
    const btn = buttonEl || getHideBalanceButton();
    if (!btn) return;

    btn.classList.toggle('is-hidden', Boolean(state.hideBalance));
    btn.setAttribute('aria-pressed', String(Boolean(state.hideBalance)));
    btn.title = state.hideBalance ? 'Mostrar saldo' : 'Ocultar saldo';
    btn.textContent = state.hideBalance ? '🙈' : '👁️';
  }

  function renderBalanceChart() {
    const container = document.getElementById('balance-evolution-chart');
    if (!container) return;

    if (!state.transactions.length) {
      container.innerHTML =
        '<p style="color: var(--text-secondary); font-size: 0.88rem; padding: 12px 0;">Adicione lançamentos para visualizar a evolução do saldo.</p>';
      return;
    }

    const sorted = [...state.transactions].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    let running = 0;
    const points = sorted
      .map((tx) => {
        const amt = Number(tx.amount) || 0;
        if (tx.type === 'income') running += amt;
        else running -= amt;
        return { date: formatDateBR(tx.date), value: running };
      })
      .slice(-10);

    const width = 640;
    const height = 190;
    const padLeft = 44;
    const padRight = 24;
    const padTop = 26;
    const padBottom = 34;

    const values = points.map((p) => p.value);
    const minVal = Math.min(0, ...values);
    const maxVal = Math.max(0, ...values);
    const range = Math.max(1, maxVal - minVal);

    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const coords = points.map((pt, idx) => {
      const x =
        points.length === 1
          ? padLeft + plotW / 2
          : padLeft + (idx / (points.length - 1)) * plotW;
      const y = padTop + ((maxVal - pt.value) / range) * plotH;
      return { ...pt, x, y };
    });

    const polylinePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
    const zeroY = padTop + ((maxVal - 0) / range) * plotH;
    const areaPath =
      coords.length > 1
        ? `M ${coords[0].x.toFixed(1)} ${zeroY.toFixed(1)} L ${coords
            .map((c) => `${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
            .join(' L ')} L ${coords[coords.length - 1].x.toFixed(1)} ${zeroY.toFixed(1)} Z`
        : '';

    const defsId = `grad_${Math.floor(Math.random() * 1000000000)}`;

    const gridLines = [0, 0.5, 1]
      .map((ratio) => {
        const y = padTop + ratio * plotH;
        const val = maxVal - ratio * range;
        return `
          <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,0.08)" stroke-dasharray="4 4" />
          <text x="${padLeft - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="rgba(255,255,255,0.55)" font-size="10">${Math.round(val)}</text>
        `;
      })
      .join('');

    const dotsAndLabels = coords
      .map((c) => {
        const dotColor = c.value >= 0 ? '#10b981' : '#ef4444';
        const labelText = state.hideBalance ? '••••' : formatBRL(c.value);
        return `
          <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="4.5" fill="${dotColor}" stroke="#0f172a" stroke-width="1.5" />
          <text x="${c.x.toFixed(1)}" y="${(c.y - 9).toFixed(1)}" text-anchor="middle" fill="#e2e8f0" font-size="10">${labelText}</text>
          <text x="${c.x.toFixed(1)}" y="${height - 10}" text-anchor="middle" fill="rgba(255,255,255,0.6)" font-size="10">${c.date}</text>
        `;
      })
      .join('');

    container.innerHTML = `
      <div style="width: 100%; overflow-x: auto;">
        <svg viewBox="0 0 ${width} ${height}" style="width: 100%; min-width: 360px; height: auto; display: block;">
          <defs>
            <linearGradient id="${defsId}" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#3b82f6" stop-opacity="0.55" />
              <stop offset="65%" stop-color="#3b82f6" stop-opacity="0.10" />
              <stop offset="100%" stop-color="#3b82f6" stop-opacity="0.0" />
            </linearGradient>
            <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feComposite in="SourceGraphic" in2="blur" operator="over" />
            </filter>
          </defs>
          ${gridLines}
          <line x1="${padLeft}" y1="${zeroY.toFixed(1)}" x2="${width - padRight}" y2="${zeroY.toFixed(1)}" stroke="rgba(255,255,255,0.22)" stroke-width="1" />
          ${areaPath ? `<path d="${areaPath}" fill="url(#${defsId})" />` : ''}
          ${
            coords.length > 1
              ? `<polyline fill="none" stroke="#3b82f6" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" filter="url(#glow)" points="${polylinePoints}" />`
              : ''
          }
          ${dotsAndLabels}
        </svg>
      </div>
    `;
  }

  function getFilteredTransactions() {
    return state.transactions.filter((tx) => {
      if (state.filterStartDate && tx.date < state.filterStartDate) return false;
      if (state.filterEndDate && tx.date > state.filterEndDate) return false;
      return true;
    });
  }

  function deleteTransactionById(id) {
    state.transactions = state.transactions.filter((item) => item.id !== id);
    saveState();
    renderAll();
  }

  function renderTransactions() {
    const tbody =
      document.getElementById('transactions-tbody') ||
      document.querySelector('#transactions-table tbody') ||
      document.querySelector('table tbody');
    if (!tbody) return;

    const list = getFilteredTransactions();
    if (!list.length) {
      tbody.innerHTML =
        '<tr><td colspan="6" style="text-align: center; color: var(--text-secondary); padding: 16px;">Nenhum lançamento encontrado.</td></tr>';
      return;
    }

    const typeLabels = {
      income: 'Entrada',
      expense: 'Saída',
      investment: 'Investimento'
    };

    tbody.innerHTML = list
      .map((tx) => {
        const parcelaInfo =
          tx.installmentNumber && tx.totalInstallments && tx.totalInstallments > 1
            ? ` (${tx.installmentNumber}/${tx.totalInstallments}x)`
            : tx.totalInstallments && tx.totalInstallments > 1
              ? ` (${tx.totalInstallments}x)`
              : '';
        const amountDisplay = state.hideBalance ? '••••••' : formatBRL(tx.amount);
        return `
          <tr>
            <td>${formatDateBR(tx.date)}</td>
            <td>${escapeHtml(tx.description)}${parcelaInfo}</td>
            <td>${escapeHtml(tx.category || 'Outros')}</td>
            <td>${typeLabels[tx.type] || 'Saída'}</td>
            <td>${amountDisplay}</td>
            <td class="no-print">
              <button type="button" class="btn-secondary delete-tx-btn" data-id="${escapeHtml(tx.id)}" title="Excluir lançamento" style="padding: 4px 10px; font-size: 0.78rem;">🗑️ Excluir</button>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('.delete-tx-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        deleteTransactionById(btn.dataset.id);
      });
    });
  }

  function payInstallmentById(id) {
    const tx = state.transactions.find((item) => item.id === id);
    if (!tx) return;
    tx.isPaid = true;
    tx.paidInstallments = Math.max(Number(tx.paidInstallments) || 0, Number(tx.installmentNumber) || 1);
    saveState();
    renderAll();
  }

  function renderInstallments() {
    const listEl = document.getElementById('installments-list');
    if (!listEl) return;

    const items = state.transactions
      .filter((tx) => Number(tx.totalInstallments) > 1)
      .sort((a, b) => {
        const dateCmp = String(a.date).localeCompare(String(b.date));
        if (dateCmp !== 0) return dateCmp;
        return (Number(a.installmentNumber) || 1) - (Number(b.installmentNumber) || 1);
      });

    if (!items.length) {
      listEl.innerHTML =
        '<p style="color: var(--text-secondary); font-size: 0.9rem;">Nenhuma compra parcelada cadastrada. Informe 2 ou mais parcelas ao criar um lançamento.</p>';
      return;
    }

    listEl.innerHTML = items
      .map((tx) => {
        const total = Number(tx.totalInstallments) || 1;
        const num = Number(tx.installmentNumber) || 1;
        const isPaid = Boolean(tx.isPaid) || (Number(tx.paidInstallments) || 0) >= num;
        const installmentAmount = Number(tx.amount) || 0;
        const dueAmount = isPaid ? 0 : installmentAmount;

        return `
          <div class="card installment-row-card" style="margin: 0; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 16px;">
            <div style="min-width: 180px; flex: 1 1 220px;">
              <div style="font-weight: 600; font-size: 0.96rem; margin-bottom: 4px;">
                ${escapeHtml(tx.description)} <span style="color: var(--text-secondary); font-weight: 500;">(${num}/${total}x)</span>
              </div>
              <div style="font-size: 0.84rem; color: var(--text-secondary);">
                Data de pagamento: <strong>${formatDateBR(tx.date)}</strong> · Categoria: ${escapeHtml(tx.category || 'Outros')}
              </div>
            </div>

            <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 16px;">
              <div style="font-size: 0.86rem;">
                <div>Valor: <strong>${formatBRL(installmentAmount)}</strong></div>
                <div>Valor a pagar: <strong style="color: ${isPaid ? '#10b981' : 'inherit'};">${formatBRL(dueAmount)}</strong></div>
              </div>

              <div style="display: flex; align-items: center; gap: 8px;">
                <button
                  type="button"
                  class="${isPaid ? 'btn-secondary' : 'btn-primary'} pay-installment-btn"
                  data-id="${escapeHtml(tx.id)}"
                  ${isPaid ? 'disabled' : ''}
                  style="padding: 6px 12px; font-size: 0.82rem;"
                >
                  ${isPaid ? 'Pago' : 'Pagar parcela'}
                </button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('.pay-installment-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        payInstallmentById(btn.dataset.id);
      });
    });
  }function renderGoals() {
    const listEl = document.getElementById('goals-list');
    if (!listEl) return;

    if (!state.goals.length) {
      listEl.innerHTML =
        '<p style="color: var(--text-secondary); font-size: 0.9rem;">Nenhuma meta cadastrada ainda.</p>';
      return;
    }

    const { expense } = computeSummary();

    listEl.innerHTML = state.goals
      .map((goal) => {
        const target = Math.max(1, Number(goal.target) || 0);
        const pct = Math.min(100, Math.round((expense / target) * 100));
        return `
          <div class="card" style="margin: 0 0 12px 0; padding: 14px 16px;">
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 6px;">
              <strong>${escapeHtml(goal.title)}</strong>
              <span style="font-size: 0.85rem; color: var(--text-secondary);">${pct}% de ${formatBRL(target)}</span>
            </div>
            <div style="width: 100%; height: 8px; background: rgba(255,255,255,0.08); border-radius: 999px; overflow: hidden;">
              <div style="width: ${pct}%; height: 100%; background: #3b82f6;"></div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderSubscriptionBanner() {
    const bannerEl = document.getElementById('subscription-status-banner');
    if (!bannerEl) return;

    if (!state.subscription) {
      bannerEl.textContent = 'Plano atual: Gratuito / Sem assinatura ativa.';
      return;
    }

    const expDate = state.subscription.expiresAt ? formatDateBR(state.subscription.expiresAt) : '-';
    bannerEl.textContent = `Plano ativo: ${state.subscription.planName || 'Assinatura'} · Válido até ${expDate}`;
  }

  async function submitCheckout({ mode, planName, isTrial }) {
    const emailInput = document.getElementById('login-email') || document.getElementById('reg-email');
    const phoneInput = document.getElementById('reg-phone');
    const nameInput = document.getElementById('reg-name');

    const payload = {
      name: (nameInput && nameInput.value.trim()) || (state.session && state.session.name) || 'Cliente',
      email:
        (emailInput && emailInput.value.trim()) ||
        (state.session && state.session.email) ||
        'cliente@exemplo.com',
      phone:
        (phoneInput && phoneInput.value.trim()) ||
        (state.session && state.session.phone) ||
        '11999999999',
      whatsappConsent: true,
      mode,
      planName,
      isTrial
    };

    try {
      const res = await fetch('/api/subscriptions/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.ok && data.subscription) {
        state.subscription = data.subscription;
        saveState();
        renderSubscriptionBanner();
        alert(data.message || 'Assinatura registrada com sucesso.');
      } else {
        alert(data.error || 'Não foi possível concluir o registro.');
      }
    } catch (err) {
      console.error('Erro no checkout:', err);
      const fallbackExpires = addMonthsISO(todayISO(), isTrial ? 0 : 1);
      state.subscription = {
        planName: planName || (isTrial ? 'Teste Gratuito (7 dias)' : 'Assinatura Mensal'),
        expiresAt: isTrial
          ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
          : `${fallbackExpires}T23:59:59.000Z`
      };
      saveState();
      renderSubscriptionBanner();
      alert('Registro salvo localmente.');
    }
  }

  function addTransaction(txData) {
    const totalInstallments = Math.max(1, parseInt(txData.totalInstallments, 10) || 1);
    const baseDate = txData.date || todayISO();
    const baseAmount = parseCurrencyInput(txData.amount);
    const baseId = `${Date.now()}_${Math.floor(Math.random() * 1000)}`;

    if (totalInstallments > 1) {
      const groupId = `grp_${baseId}`;
      const rawPerInstallment = baseAmount / totalInstallments;
      const perInstallment = Math.round(rawPerInstallment * 100) / 100;
      const remainder = Math.round((baseAmount - perInstallment * totalInstallments) * 100) / 100;

      const createdInstallments = [];
      for (let i = 0; i < totalInstallments; i += 1) {
        const installmentAmount =
          i === totalInstallments - 1
            ? Math.round((perInstallment + remainder) * 100) / 100
            : perInstallment;

        createdInstallments.push({
          id: `${baseId}_${i + 1}`,
          installmentGroupId: groupId,
          description: txData.description,
          amount: installmentAmount,
          date: addMonthsISO(baseDate, i),
          type: txData.type || 'expense',
          category: txData.category || 'Outros',
          totalInstallments,
          installmentNumber: i + 1,
          paidInstallments: 0,
          isPaid: false
        });
      }

      state.transactions.unshift(...createdInstallments.reverse());
    } else {
      state.transactions.unshift({
        id: baseId,
        description: txData.description,
        amount: baseAmount,
        date: baseDate,
        type: txData.type || 'expense',
        category: txData.category || 'Outros',
        totalInstallments: 1,
        installmentNumber: 1,
        paidInstallments: 0,
        isPaid: false
      });
    }

    saveState();
    renderAll();
  }

  function extractInstallmentsCount(normalizedText) {
    const numberWords = {
      uma: 1,
      um: 1,
      duas: 2,
      dois: 2,
      tres: 3,
      quatro: 4,
      cinco: 5,
      seis: 6,
      sete: 7,
      oito: 8,
      nove: 9,
      dez: 10,
      onze: 11,
      doze: 12
    };

    const patterns = [
      /\b(\d{1,2})\s*x\s*(?:de\s*)?(?:r\$\s*)?\d/i,
      /(?:em|parcelado\s+em|parcelas?\s+em|de)\s+(\d{1,2})\s*(?:x|vezes|parcelas?)\b/i,
      /\b(\d{1,2})\s*(?:x|vezes|parcelas?)\b/i,
      /\b0?([2-9]|1[0-2])\s*\/\s*0?([2-9]|1[0-2])\b/
    ];

    for (const regex of patterns) {
      const match = normalizedText.match(regex);
      if (match) {
        const candidate = parseInt(match[2] || match[1], 10);
        if (candidate >= 2 && candidate <= 72) {
          return candidate;
        }
      }
    }

    const wordKeys = Object.keys(numberWords).join('|');
    const wordRegex = new RegExp(
      `(?:em|parcelado\\s+em|parcelas?\\s+em|de)\\s+(${wordKeys})\\s*(?:x|vezes|parcelas?)\\b|\\b(${wordKeys})\\s*(?:x|vezes|parcelas?)\\b`,
      'i'
    );
    const wordMatch = normalizedText.match(wordRegex);
    if (wordMatch) {
      const word = (wordMatch[1] || wordMatch[2] || '').toLowerCase();
      const parsedWordInst = numberWords[word] || 1;
      if (parsedWordInst >= 2 && parsedWordInst <= 72) {
        return parsedWordInst;
      }
    }

    return 1;
  }

  function parseVoiceCommand(rawTranscript) {
    const originalText = String(rawTranscript || '').trim();
    const normalized = originalText
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    let type = 'expense';
    if (/\b(recebi|receita|entrada|salario|salarios|deposito|ganhei|freela|venda|pix recebido)\b/.test(normalized)) {
      type = 'income';
    } else if (/\b(investi|investimento|aporte|acao|acoes|tesouro|cdb|fii|cripto|bolsa)\b/.test(normalized)) {
      type = 'investment';
    }

    const totalInstallments = extractInstallmentsCount(normalized);

    let amount = 0;
    const currencyMatch = normalized.match(
      /(?:r\$\s*)(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?)/i
    );
    if (currencyMatch) {
      amount = parseCurrencyInput(currencyMatch[1]);
    }
    if (amount <= 0) {
      const anyNumberMatch = normalized.match(/\b(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?)\b/);
      if (anyNumberMatch) {
        amount = parseCurrencyInput(anyNumberMatch[1]);
      }
    }

    let cleanedDesc = originalText
      .replace(/r\$/gi, ' ')
      .replace(/\$/g, ' ')
      .replace(/\b(cifrao|reais|real|de|em|no|na|nos|nas|por|para|parcelado|parcelas?|vezes|x)\b/gi, ' ')
      .replace(/\b(uma|um|duas|dois|tr[eê]s|quatro|cinco|seis|sete|oito|nove|dez|onze|doze)\b/gi, ' ')
      .replace(/\b(comprei|gastei|paguei|lancamento|lancar|recebi|entrada|investi|investimento|aporte|no\s+estabelecimento|estabelecimento)\b/gi, ' ')
      .replace(/\d{1,3}(?:\.\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleanedDesc) {
      cleanedDesc =
        type === 'income'
          ? 'Entrada por voz'
          : type === 'investment'
            ? 'Investimento por voz'
            : 'Compra por voz';
    } else {
      cleanedDesc = cleanedDesc.charAt(0).toUpperCase() + cleanedDesc.slice(1);
    }

    return {
      description: cleanedDesc,
      amount,
      type,
      totalInstallments,
      date: todayISO(),
      category: 'Outros'
    };
  }

  function normalizeForMatch(text) {
    return String(text || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function isNoiseTokenOrContext(rawToken, contextText) {
    const token = String(rawToken || '').trim();
    const normCtx = normalizeForMatch(contextText);
    const digitsOnly = token.replace(/\D/g, '');

    // Códigos de barras, chaves de acesso, protocolos, numeração longa ou sem centavos
    if (digitsOnly.length >= 7) return true;
    if (!/[.,]\d{2}$/.test(token) && digitsOnly.length >= 5) return true;

    // Datas, horas, CNPJ, CPF, CEP, telefone, códigos de autorização/NSU/transação
    if (/\b\d{1,2}[/:.-]\d{1,2}(?:[/:.-]\d{2,4})?\b/.test(contextText)) return true;
    if (/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/.test(contextText)) return true;
    if (/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/.test(contextText)) return true;
    if (
      /\b(chave\s*de\s*acesso|codigo\s*de\s*barras|cod\.\s*barras|protocolo|autenticacao|autorizacao|nsu|cv|tid|id\s*da\s*transacao|transacao|pedido|nota\s*fiscal|serie|coo|ccf|cnpj|cpf|cep|hora|horario|agencia|conta)\b/.test(
        normCtx
      )
    ) {
      return true;
    }

    return false;
  }

  function extractReceiptData(file, rawTextContent) {
    const fileName = String(file?.name || 'comprovante').replace(/\.[^/.]+$/, '');
    const cleanFileName = fileName.replace(/[_-]+/g, ' ').trim();
    const rawText = String(rawTextContent || '').trim();
    const combinedSource = [rawText, cleanFileName].join(' ').trim();
    const normalized = normalizeForMatch(combinedSource);

    let type = 'expense';
    if (/\b(recebi|receita|entrada|salario|deposito|ganhei|freela|venda|pix recebido)\b/.test(normalized)) {
      type = 'income';
    } else if (/\b(investi|investimento|aporte|acao|acoes|tesouro|cdb|fii|cripto|bolsa)\b/.test(normalized)) {
      type = 'investment';
    }

    const totalInstallments = extractInstallmentsCount(normalized);

    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    // Padrão rigoroso de moeda BR com centavos (ex.: 4.378,00 / 4378,00 / 437,80)
    const currencyValueRegex = /(?:r\$\s*)?(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})/gi;
    const candidates = [];

    const inspectLine = (line, lineIndex) => {
      const prevLine = lines[lineIndex - 1] || '';
      const nextLine = lines[lineIndex + 1] || '';
      const windowText = [prevLine, line, nextLine].join(' ');
      const normLine = normalizeForMatch(line);
      const normWindow = normalizeForMatch(windowText);

      // Detecta padrão "10x de R$ 437,80" para identificar valor da parcela vs total
      const installmentPriceMatch = line.match(
        new RegExp(`\\b(\\d{1,2})\\s*x\\s*(?:de\\s*)?(?:r\\$\\s*)?(\\d{1,3}(?:\\.\\d{3})*,\\d{2}|\\d+,\\d{2})`, 'i')
      );
      const installmentUnitVal = installmentPriceMatch
        ? parseCurrencyInput(installmentPriceMatch[2])
        : null;

      for (const match of line.matchAll(currencyValueRegex)) {
        const rawMatchStr = match[0];
        const numPart = match[1];
        const val = parseCurrencyInput(numPart);

        if (!Number.isFinite(val) || val <= 0 || val >= 1000000) continue;

        const matchStart = match.index ?? 0;
        const localSlice = line.slice(Math.max(0, matchStart - 28), Math.min(line.length, matchStart + rawMatchStr.length + 28));

        if (isNoiseTokenOrContext(numPart, localSlice) || isNoiseTokenOrContext(numPart, windowText)) {
          continue;
        }

        let score = 0;

        // Forte prioridade para linhas que marcam explicitamente o valor total da compra/pagamento
        if (/\b(valor\s*total|total\s*geral|total\s*a\s*pagar|total\s*da\s*compra|valor\s*pago|total\s*pago|total)\b/.test(normLine)) {
          score += 65;
        } else if (/\b(valor\s*total|total\s*geral|total\s*a\s*pagar|total|valor\s*pago)\b/.test(normWindow)) {
          score += 30;
        }

        if (/r\$/i.test(rawMatchStr) || /r\$/i.test(line)) {
          score += 20;
        }

        if (/\b(aprovado|aprovada|pagamento\s*aprovado|compra\s*aprovada|mercado\s*pago|credito)\b/.test(normWindow)) {
          score += 18;
        }

        // Se este valor for o valor unitário de uma parcela ("10x de R$ 437,80"), penaliza levemente
        // frente ao valor total cheio, a menos que não exista total explícito
        if (
          installmentUnitVal !== null &&
          Math.abs(val - installmentUnitVal) < 0.01 &&
          !/\b(valor\s*total|total\s*geral|total\s*a\s*pagar|total)\b/.test(normLine)
        ) {
          score -= 18;
        }

        // Penaliza linhas de subtotal/desconto/troco/juros/taxa
        if (/\b(subtotal|desconto|troco|juros|multa|taxa|tarifa)\b/.test(normLine)) {
          score -= 35;
        }

        candidates.push({
          value: val,
          score,
          lineIndex
        });
      }
    };

    lines.forEach((line, idx) => inspectLine(line, idx));

    // Se algum candidato tem marcador explícito de total, prioriza fortemente entre eles
    const totalMarked = candidates.filter((c) => c.score >= 55);
    let amount = 0;

    if (totalMarked.length > 0) {
      totalMarked.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return b.value - a.value;
      });
      amount = totalMarked[0].value;
    } else if (candidates.length > 0) {
      candidates.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return b.value - a.value;
      });
      amount = candidates[0].value;
    }

    // Se identificamos N parcelas e um valor candidato parece ser o valor da parcela (ex.: 437,80 * 10 = 4378,00)
    // e o total explícito não foi lido, tenta verificar se há total próximo
    if (amount > 0 && totalInstallments > 1 && totalMarked.length === 0) {
      const possibleTotalFromInstallment = Math.round(amount * totalInstallments * 100) / 100;
      const matchingTotalCandidate = candidates.find(
        (c) => Math.abs(c.value - possibleTotalFromInstallment) < 0.05
      );
      if (matchingTotalCandidate && matchingTotalCandidate.score >= 10) {
        amount = matchingTotalCandidate.value;
      }
    }

    if (!amount || amount <= 0) {
      const parsedFallback = parseVoiceCommand(combinedSource);
      if (parsedFallback.amount > 0 && parsedFallback.amount < 1000000) {
        amount = parsedFallback.amount;
      }
    }

    if (!amount || amount <= 0) {
      const formVals = getTransactionFormElements();
      const manualAmt = parseCurrencyInput(formVals.amountInput?.value);
      amount = manualAmt > 0 ? manualAmt : 0;
    }

    let description = '';
    const merchantLine = lines.find((line) => {
      const normL = normalizeForMatch(line);
      const digitCount = (line.match(/\d/g) || []).length;
      return (
        line.length >= 3 &&
        line.length <= 45 &&
        digitCount <= 4 &&
        !/\b(comprovante|recibo|cupom|fiscal|cnpj|cpf|data|hora|total|subtotal|parcela|pagamento|pix|credito|debito|r\$|nsu|autenticacao|protocolo)\b/.test(
          normL
        )
      );
    });

    if (merchantLine) {
      description = merchantLine.replace(/\s+/g, ' ').trim();
    } else if (/mercado\s*pago/i.test(combinedSource)) {
      description = 'Mercado Pago';
    } else {
      const parsedDesc = parseVoiceCommand(cleanFileName).description;
      if (
        parsedDesc &&
        parsedDesc !== 'Compra por voz' &&
        parsedDesc !== 'Entrada por voz' &&
        parsedDesc !== 'Investimento por voz'
      ) {
        description = parsedDesc;
      } else {
        description = cleanFileName
          ? cleanFileName.charAt(0).toUpperCase() + cleanFileName.slice(1)
          : 'Comprovante escaneado';
      }
    }

    return {
      description,
      amount,
      type,
      totalInstallments,
      date: todayISO(),
      category: 'Outros'
    };
  }

  function preprocessImageForOcr(file) {
    return new Promise((resolve) => {
      try {
        if (typeof document === 'undefined' || typeof Image === 'undefined') {
          resolve(file);
          return;
        }

        const reader = new FileReader();
        reader.onload = (ev) => {
          const img = new Image();
          img.onload = () => {
            try {
              const scale = img.width < 1200 ? Math.min(2.5, 1400 / Math.max(1, img.width)) : 1.5;
              const canvas = document.createElement('canvas');
              canvas.width = Math.max(1, Math.round(img.width * scale));
              canvas.height = Math.max(1, Math.round(img.height * scale));
              const ctx = canvas.getContext('2d');
              if (!ctx) {
                resolve(file);
                return;
              }

              ctx.filter = 'grayscale(100%) contrast(145%) brightness(108%)';
              ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

              canvas.toBlob(
                (blob) => {
                  resolve(blob || file);
                },
                'image/png',
                0.95
              );
            } catch (_) {
              resolve(file);
            }
          };
          img.onerror = () => resolve(file);
          img.src = ev.target?.result || '';
        };
        reader.onerror = () => resolve(file);
        reader.readAsDataURL(file);
      } catch (_) {
        resolve(file);
      }
    });
  }

  async function readReceiptFileText(file) {
    if (!file) return '';
    const isTextLike =
      file.type.startsWith('text/') ||
      /\.(txt|csv|json|xml|html|htm|md)$/i.test(file.name || '');

    if (isTextLike && typeof file.text === 'function') {
      try {
        return await file.text();
      } catch (err) {
        console.warn('[Meu Financeiro] Falha ao ler arquivo de texto do comprovante:', err);
        return '';
      }
    }

    const isImage =
      (file.type && file.type.startsWith('image/')) ||
      /\.(jpg|jpeg|png|webp|gif|bmp|heic|heif)$/i.test(file.name || '');

    if (isImage && window.Tesseract && typeof window.Tesseract.recognize === 'function') {
      try {
        notifyUser(`Escaneando imagem "${file.name}"...`);
        const preparedInput = await preprocessImageForOcr(file);
        const ocrPromise = window.Tesseract.recognize(preparedInput, 'por');
        const timeoutPromise = new Promise((resolve) => {
          setTimeout(() => resolve({ data: { text: '' } }), 20000);
        });
        const ocrResult = await Promise.race([ocrPromise, timeoutPromise]);
        const extractedText = String(ocrResult?.data?.text || '').trim();
        console.log('[Meu Financeiro] Texto OCR bruto:', extractedText);
        return extractedText;
      } catch (ocrErr) {
        console.warn('[Meu Financeiro] OCR indisponível ou falhou, usando fallback:', ocrErr);
        return '';
      }
    }

    return '';
  }

  function getScanControls() {
    const scanReceiptBtn =
      document.getElementById('scan-receipt-btn') ||
      document.querySelector('[data-action*="scan"], [id*="scan-receipt"], [id*="receipt-scan"]');

    const fileInput =
      document.getElementById('receipt-file-input') ||
      document.querySelector(
        'input[type="file"][id*="receipt"], input[type="file"][name*="receipt"], input[type="file"]'
      );

    return { scanReceiptBtn, fileInput };
  }

  function getTransactionFormElements() {
    const txForm =
      document.getElementById('transaction-form') ||
      document.querySelector('form[data-form="transaction"]') ||
      document.querySelector('form');

    const descInput =
      document.getElementById('description') ||
      document.getElementById('tx-description') ||
      document.getElementById('estabelecimento') ||
      txForm?.querySelector('input[name="description"], input[id*="desc"], input[id*="estab"]');

    const amountInput =
      document.getElementById('amount') ||
      document.getElementById('tx-amount') ||
      document.getElementById('valor') ||
      txForm?.querySelector('input[name="amount"], input[id*="amount"], input[id*="valor"]');

    const dateInput =
      document.getElementById('date') ||
      document.getElementById('tx-date') ||
      document.getElementById('data') ||
      txForm?.querySelector('input[type="date"], input[name="date"]');

    const typeInput =
      document.getElementById('type') ||
      document.getElementById('tx-type') ||
      document.getElementById('tipo') ||
      txForm?.querySelector('select[name="type"], select[id*="type"], select[id*="tipo"]');

    const catInput =
      document.getElementById('category') ||
      document.getElementById('tx-category') ||
      document.getElementById('categoria') ||
      txForm?.querySelector('select[name="category"], select[id*="category"], select[id*="categoria"]');

    const instInput =
      document.getElementById('installments') ||
      document.getElementById('tx-installments') ||
      document.getElementById('parcelas') ||
      txForm?.querySelector('input[name="installments"], input[id*="installment"], input[id*="parcela"]');

    return { txForm, descInput, amountInput, dateInput, typeInput, catInput, instInput };
  }

  function applyVoiceTransaction(transcript) {
    console.log('[Meu Financeiro] Transcrição recebida pela voz:', transcript);
    const parsed = parseVoiceCommand(transcript);
    console.log('[Meu Financeiro] Dados extraídos da voz:', parsed);

    if (!parsed.amount || parsed.amount <= 0) {
      notifyUser(`Ouvi "${transcript}", mas não identifiquei um valor maior que zero.`);
      return;
    }

    const { txForm, descInput, amountInput, dateInput, typeInput, catInput, instInput } =
      getTransactionFormElements();

    if (descInput) descInput.value = parsed.description;
    if (amountInput) {
      amountInput.value =
        amountInput.type === 'number'
          ? String(parsed.amount)
          : parsed.amount.toFixed(2).replace('.', ',');
    }
    if (dateInput) dateInput.value = parsed.date;
    if (typeInput) typeInput.value = parsed.type;
    if (catInput && !catInput.value) catInput.value = parsed.category;
    if (instInput) instInput.value = String(parsed.totalInstallments);

    addTransaction(parsed);

    if (txForm) {
      txForm.reset();
      if (dateInput) dateInput.value = todayISO();
    }

    resetVoicePrompt();
  }

  function renderAll() {
    renderDashboard();
    renderTransactions();
    renderGoals();
    renderInstallments();
    renderSubscriptionBanner();
  }

  window.renderAll = renderAll;

  function bindEvents() {
    const hideBtn = getHideBalanceButton();
    if (hideBtn) {
      hideBtn.addEventListener('click', (e) => {
        e.preventDefault();
        state.hideBalance = !state.hideBalance;
        saveState();
        renderDashboard();
        renderTransactions();
        toggleHideBalanceVisual(hideBtn);
      });
    } else {
      console.warn('[Meu Financeiro] Botão de ocultar saldo não encontrado.');
    }

    const navButtons = document.querySelectorAll('.nav-item[data-section]');
    navButtons.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        showSection(btn.dataset.section);
      });
    });

    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', (e) => {
        e.preventDefault();
        state.session = null;
        saveState();
        showSection('dashboard-section');
        resetVoicePrompt();
      });
    }

    const showRegisterBtn = document.getElementById('show-register-btn');
    const showLoginBtn = document.getElementById('show-login-btn');
    const loginForm = document.getElementById('login-form');
    const registerForm = document.getElementById('register-form');

    if (showRegisterBtn && loginForm && registerForm) {
      showRegisterBtn.addEventListener('click', () => {
        loginForm.style.display = 'none';
        registerForm.style.display = 'block';
      });
    }
    if (showLoginBtn && loginForm && registerForm) {
      showLoginBtn.addEventListener('click', () => {
        registerForm.style.display = 'none';
        loginForm.style.display = 'block';
      });
    }
    if (loginForm) {
      loginForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const emailVal = (document.getElementById('login-email')?.value || '').trim();
        state.session = { email: emailVal || 'usuario@local.app' };
        saveState();
        renderAuthVisibility();
      });
    }
    if (registerForm) {
      registerForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const nameVal = (document.getElementById('reg-name')?.value || '').trim();
        const emailVal = (document.getElementById('reg-email')?.value || '').trim();
        const phoneVal = (document.getElementById('reg-phone')?.value || '').trim();
        state.session = { name: nameVal || 'Usuário', email: emailVal, phone: phoneVal };
        saveState();
        renderAuthVisibility();
      });
    }

    const { txForm, descInput, amountInput, dateInput, typeInput, catInput, instInput } =
      getTransactionFormElements();
    if (txForm) {
      txForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const description = (descInput && descInput.value.trim()) || 'Lançamento';
        const amount = parseCurrencyInput(amountInput && amountInput.value);
        const date = (dateInput && dateInput.value) || todayISO();
        const type = (typeInput && typeInput.value) || 'expense';
        const category = (catInput && catInput.value) || 'Outros';
        const totalInstallments = Math.max(1, parseInt(instInput && instInput.value, 10) || 1);

        if (amount <= 0) {
          alert('Informe um valor maior que zero.');
          return;
        }

        addTransaction({ description, amount, date, type, category, totalInstallments });
        txForm.reset();
        if (dateInput) dateInput.value = todayISO();
        resetVoicePrompt();
      });
    } else {
      console.warn('[Meu Financeiro] Formulário #transaction-form não encontrado.');
    }

    const { scanReceiptBtn, fileInput } = getScanControls();
    if (scanReceiptBtn && !scanReceiptBtn.dataset.scanBound) {
      scanReceiptBtn.dataset.scanBound = '1';
      const originalBtnLabel = scanReceiptBtn.textContent;

      scanReceiptBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();

        const currentControls = getScanControls();
        const activeInput = currentControls.fileInput;
        const file =
          activeInput && activeInput.files && activeInput.files[0] ? activeInput.files[0] : null;

        if (!file) {
          notifyUser(
            !activeInput
              ? 'Erro: campo de seleção de arquivo (input[type="file"]) não encontrado na tela.'
              : 'Selecione uma imagem, PDF ou arquivo de comprovante antes de escanear.'
          );
          return;
        }

        scanReceiptBtn.disabled = true;
        scanReceiptBtn.textContent = 'Escaneando...';
        notifyUser(`Escaneando "${file.name}"...`);

        try {
          const rawText = await readReceiptFileText(file);
          const txData = extractReceiptData(file, rawText);
          console.log('[Meu Financeiro] Dados extraídos do comprovante:', txData);

          if (!txData.amount || txData.amount <= 0) {
            notifyUser(
              `Não consegui identificar o valor total com segurança em "${file.name}". Confira ou digite o valor manualmente.`
            );
            return;
          }

          addTransaction(txData);

          if (activeInput) {
            activeInput.value = '';
          }

          const formEls = getTransactionFormElements();
          if (formEls.txForm) {
            formEls.txForm.reset();
            if (formEls.dateInput) formEls.dateInput.value = todayISO();
          }

          if (txData.totalInstallments > 1) {
            renderInstallments();
            notifyUser(
              `Comprovante lançado em ${txData.totalInstallments}x (${txData.description} · ${formatBRL(txData.amount)}). Pronto para o próximo!`
            );
          } else {
            notifyUser(
              `Comprovante lançado à vista (${txData.description} · ${formatBRL(txData.amount)}). Pronto para o próximo!`
            );
          }
        } catch (err) {
          console.error('[Meu Financeiro] Erro ao escanear comprovante:', err);
          notifyUser(`Falha ao subir comprovante: ${err?.message || 'erro inesperado'}.`);
        } finally {
          scanReceiptBtn.disabled = false;
          scanReceiptBtn.textContent = originalBtnLabel || 'Escanear';
        }
      });
    } else if (!scanReceiptBtn) {
      console.warn('[Meu Financeiro] Botão de escanear comprovante não encontrado.');
    }

    const goalForm = document.getElementById('goal-form');
    if (goalForm) {
      goalForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const titleInput = document.getElementById('goal-title');
        const targetInput = document.getElementById('goal-target');

        const title = (titleInput && titleInput.value.trim()) || '';
        const target = parseCurrencyInput(targetInput && targetInput.value);

        if (!title || target <= 0) {
          alert('Preencha o nome da meta e um valor alvo maior que zero.');
          return;
        }

        state.goals.push({
          id: `${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          title,
          target
        });
        state.monthlyLimit = target;
        saveState();
        renderGoals();
        renderDashboard();
        goalForm.reset();
      });
    }

    const startFilter = document.getElementById('filter-start-date');
    const endFilter = document.getElementById('filter-end-date');
    const clearFilterBtn = document.getElementById('clear-filter-btn');
    const printReportBtn = document.getElementById('print-report-btn');

    if (startFilter) {
      startFilter.addEventListener('change', () => {
        state.filterStartDate = startFilter.value || '';
        renderTransactions();
      });
    }
    if (endFilter) {
      endFilter.addEventListener('change', () => {
        state.filterEndDate = endFilter.value || '';
        renderTransactions();
      });
    }
    if (clearFilterBtn) {
      clearFilterBtn.addEventListener('click', () => {
        state.filterStartDate = '';
        state.filterEndDate = '';
        if (startFilter) startFilter.value = '';
        if (endFilter) endFilter.value = '';
        renderTransactions();
      });
    }
    if (printReportBtn) {
      printReportBtn.addEventListener('click', () => {
        window.print();
      });
    }

    const openCheckoutBtn = document.getElementById('open-checkout-btn');
    const checkoutPanel = document.getElementById('checkout-panel');
    const selectPixBtn = document.getElementById('select-pix-btn');
    const selectCardBtn = document.getElementById('select-card-btn');
    const pixBox = document.getElementById('pix-payment-box');
    const cardBox = document.getElementById('card-payment-box');

    if (openCheckoutBtn && checkoutPanel) {
      openCheckoutBtn.addEventListener('click', () => {
        checkoutPanel.style.display = 'block';
        checkoutPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    }
    if (selectPixBtn && pixBox && cardBox) {
      selectPixBtn.addEventListener('click', () => {
        pixBox.style.display = 'block';
        cardBox.style.display = 'none';
      });
    }
    if (selectCardBtn && pixBox && cardBox) {
      selectCardBtn.addEventListener('click', () => {
        cardBox.style.display = 'block';
        pixBox.style.display = 'none';
      });
    }

    const trialBtn = document.getElementById('start-trial-7d-btn');
    if (trialBtn) {
      trialBtn.addEventListener('click', () => {
        submitCheckout({
          mode: 'trial',
          planName: 'Teste Grátis (7 Dias)',
          isTrial: true
        });
      });
    }

    const copyPixBtn = document.getElementById('copy-pix-btn');
    const pixInput = document.getElementById('pix-key-input');
    if (copyPixBtn && pixInput) {
      copyPixBtn.addEventListener('click', () => {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(pixInput.value).catch(() => {});
        }
        pixInput.select();
        try {
          document.execCommand('copy');
        } catch (_) {}
        alert('Chave Pix copiada: ' + pixInput.value);
      });
    }

    const confirmCardBtn = document.getElementById('confirm-card-btn');
    if (confirmCardBtn) {
      confirmCardBtn.addEventListener('click', () => {
        const selectedPlan = document.querySelector('input[name="plan"]:checked');
        const planValue = selectedPlan ? selectedPlan.value : 'mensal';
        const planName =
          planValue === 'anual'
            ? 'Plano Anual'
            : planValue === 'trial_7_days'
              ? 'Teste Grátis (7 Dias)'
              : 'Plano Mensal';
        submitCheckout({
          mode: 'upgrade',
          planName,
          isTrial: planValue === 'trial_7_days'
        });
      });
    }

    console.log('[Meu Financeiro] Eventos vinculados:', {
      navButtons: navButtons.length,
      hideBtn: Boolean(hideBtn),
      txForm: Boolean(txForm),
      scanReceiptBtn: Boolean(scanReceiptBtn),
      fileInput: Boolean(fileInput)
    });
  }

  function setupVoice() {
    const startBtn =
      document.getElementById('start-record-btn') ||
      document.querySelector('[data-action="record-voice"], #voice-btn, .voice-record-btn');
    const waves = document.getElementById('voice-waves');
    if (!startBtn) {
      console.warn('[Meu Financeiro] Botão de voz não encontrado.');
      return;
    }

    const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognitionAPI) {
      startBtn.addEventListener('click', () => {
        notifyUser('Reconhecimento de voz não suportado neste navegador. Use Chrome ou Edge.');
      });
      return;
    }

    const recognition = new SpeechRecognitionAPI();
    recognition.lang = 'pt-BR';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    let finalTranscript = '';
    let latestTranscript = '';
    let processedForCurrentSession = false;

    const setRecordingUI = (recording) => {
      state.isRecording = recording;
      startBtn.classList.toggle('recording', recording);
      if (waves) waves.classList.toggle('active', recording);
    };

    const finalizeVoiceCapture = () => {
      if (processedForCurrentSession) return;
      const spoken = (finalTranscript || latestTranscript || '').trim();
      setRecordingUI(false);
      if (spoken) {
        processedForCurrentSession = true;
        applyVoiceTransaction(spoken);
      } else {
        resetVoicePrompt();
      }
    };

    recognition.onstart = () => {
      finalTranscript = '';
      latestTranscript = '';
      processedForCurrentSession = false;
      setRecordingUI(true);
      notifyUser('Ouvindo... fale o estabelecimento, valor e parcelas.');
    };

    recognition.onresult = (event) => {
      let interimTranscript = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const chunk = event.results[i][0]?.transcript || '';
        if (event.results[i].isFinal) {
          finalTranscript += `${chunk} `;
        } else {
          interimTranscript += `${chunk} `;
        }
      }

      latestTranscript = (finalTranscript || interimTranscript).trim();
      if (latestTranscript) {
        notifyUser(`Ouvindo: "${latestTranscript}"`);
      }
    };

    recognition.onerror = (event) => {
      console.error('[Meu Financeiro] Erro no reconhecimento de voz:', event.error);
      setRecordingUI(false);
      processedForCurrentSession = true;
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        notifyUser('Permissão do microfone negada. Libere o acesso nas configurações do navegador.');
      } else if (event.error === 'no-speech') {
        resetVoicePrompt();
      } else {
        resetVoicePrompt();
      }
    };

    recognition.onend = () => {
      finalizeVoiceCapture();
    };

    startBtn.addEventListener('click', () => {
      if (state.isRecording) {
        recognition.stop();
        setTimeout(() => {
          finalizeVoiceCapture();
        }, 180);
      } else {
        finalTranscript = '';
        latestTranscript = '';
        processedForCurrentSession = false;
        try {
          recognition.start();
        } catch (err) {
          console.error('[Meu Financeiro] Falha ao iniciar reconhecimento:', err);
          setRecordingUI(false);
          resetVoicePrompt();
        }
      }
    });
  }

  function initApp() {
    try {
      loadState();
      const { dateInput } = getTransactionFormElements();
      if (dateInput && !dateInput.value) {
        dateInput.value = todayISO();
      }
      renderAuthVisibility();
      bindEvents();
      setupVoice();
      renderAll();
      resetVoicePrompt();
      showSection(state.activeSection || 'dashboard-section');
      toggleHideBalanceVisual();
    } catch (err) {
      console.error('Erro na inicialização do app:', err);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
  } else {
    initApp();
  }
})();