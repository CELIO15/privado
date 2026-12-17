(function () {
  const STORAGE_KEYS = {
    session: 'mf_session_v1',
    transactions: 'mf_transactions_v1',
    goals: 'mf_goals_v1',
    subscription: 'mf_subscription_v1',
    hideBalance: 'mf_hide_balance_v1'
  };

  let state = {
    session: null,
    transactions: [],
    goals: [],
    subscription: null,
    hideBalance: false,
    activeSection: 'dashboard-section',
    filterStartDate: '',
    filterEndDate: '',
    isRecording: false
  };

  function formatBRL(value) {
    const num = Number(value) || 0;
    return num.toLocaleString('pt-BR', {
      style: 'currency',
      currency: 'BRL'
    });
  }

  function formatDateBR(isoDate) {
    if (!isoDate) return '-';
    const parts = String(isoDate).slice(0, 10).split('-');
    if (parts.length !== 3) return isoDate;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }

  function todayISO() {
    return new Date().toISOString().slice(0, 10);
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

  function loadState() {
    try {
      const rawSession = localStorage.getItem(STORAGE_KEYS.session);
      const rawTx = localStorage.getItem(STORAGE_KEYS.transactions);
      const rawGoals = localStorage.getItem(STORAGE_KEYS.goals);
      const rawSub = localStorage.getItem(STORAGE_KEYS.subscription);
      const rawHide = localStorage.getItem(STORAGE_KEYS.hideBalance);

      state.session = rawSession ? JSON.parse(rawSession) : null;
      state.transactions = rawTx ? JSON.parse(rawTx) : [];
      state.goals = rawGoals ? JSON.parse(rawGoals) : [];
      state.subscription = rawSub ? JSON.parse(rawSub) : null;
      state.hideBalance = rawHide === 'true';

      if (!Array.isArray(state.transactions)) state.transactions = [];
      if (!Array.isArray(state.goals)) state.goals = [];
    } catch (err) {
      console.error('Erro ao carregar dados locais:', err);
    }
  }

  function saveState() {
    try {
      if (state.session) {
        localStorage.setItem(STORAGE_KEYS.session, JSON.stringify(state.session));
      } else {
        localStorage.removeItem(STORAGE_KEYS.session);
      }
      localStorage.setItem(STORAGE_KEYS.transactions, JSON.stringify(state.transactions));
      localStorage.setItem(STORAGE_KEYS.goals, JSON.stringify(state.goals));
      if (state.subscription) {
        localStorage.setItem(STORAGE_KEYS.subscription, JSON.stringify(state.subscription));
      } else {
        localStorage.removeItem(STORAGE_KEYS.subscription);
      }
      localStorage.setItem(STORAGE_KEYS.hideBalance, String(state.hideBalance));
    } catch (err) {
      console.error('Erro ao salvar dados locais:', err);
    }
  }

  function notifyUser(message) {
    const statusEl = document.getElementById('voice-status');
    if (statusEl) {
      statusEl.textContent = message;
    }
    console.log('[Meu Financeiro]:', message);
  }

  function showSection(sectionId) {
    state.activeSection = sectionId;
    const sections = document.querySelectorAll('.app-section');
    sections.forEach((sec) => {
      sec.style.display = sec.id === sectionId ? (sec.id === 'dashboard-section' ? 'flex' : 'block') : 'none';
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
    if (authScreen) authScreen.style.display = 'none';
    if (appScreen) appScreen.style.display = 'flex';
  }

  function computeSummary() {
    let income = 0;
    let expense = 0;
    let investment = 0;

    for (const tx of state.transactions) {
      const amount = Number(tx.amount) || 0;
      if (tx.type === 'income') income += amount;
      else if (tx.type === 'investment') investment += amount;
      else expense += amount;
    }

    const balance = income - expense - investment;
    return { balance, income, expense, investment };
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

    const monthlyGoal = state.goals.find((g) => Number(g.target) > 0);
    const limit = monthlyGoal ? Number(monthlyGoal.target) : 3000;
    const pct = limit > 0 ? Math.min(100, Math.round((expense / limit) * 100)) : 0;

    const labelEl = document.getElementById('monthly-consumption-label');
    const barEl = document.getElementById('monthly-consumption-bar');
    const msgEl = document.getElementById('monthly-alert-message');

    if (labelEl) labelEl.textContent = `${pct}% do limite (${formatBRL(limit)})`;
    if (barEl) barEl.style.width = `${pct}%`;
    if (msgEl) {
      msgEl.textContent = `Saídas atuais: ${formatBRL(expense)} de ${formatBRL(limit)} de referência mensal.`;
    }

    renderBalanceChart();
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
    const points = sorted.map((tx) => {
      const amt = Number(tx.amount) || 0;
      if (tx.type === 'income') running += amt;
      else running -= amt;
      return { date: formatDateBR(tx.date), value: running };
    }).slice(-10);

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
    const lastValue = coords[coords.length - 1].value;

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
        return `
          <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="4.5" fill="${dotColor}" stroke="#0f172a" stroke-width="1.5" />
          <text x="${c.x.toFixed(1)}" y="${(c.y - 9).toFixed(1)}" text-anchor="middle" fill="#e2e8f0" font-size="10">${formatBRL(c.value)}</text>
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
          ${
            areaPath
              ? `<path d="${areaPath}" fill="url(#${defsId})" />`
              : ''
          }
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
    const tbody = document.getElementById('transactions-tbody');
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
        return `
          <tr>
            <td>${formatDateBR(tx.date)}</td>
            <td>${escapeHtml(tx.description)}${parcelaInfo}</td>
            <td>${escapeHtml(tx.category || 'Outros')}</td>
            <td>${typeLabels[tx.type] || 'Saída'}</td>
            <td>${formatBRL(tx.amount)}</td>
            <td class="no-print">
              <button type="button" class="btn-secondary delete-tx-btn" data-id="${tx.id}" title="Excluir lançamento" style="padding: 4px 10px; font-size: 0.78rem;">🗑️ Excluir</button>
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

  function renderInstallments() {
    const listEl = document.getElementById('installments-list');
    if (!listEl) return;

    const items = state.transactions
      .filter((tx) => Number(tx.totalInstallments) > 1)
      .sort((a, b) => {
        const dateCmp = String(a.date).localeCompare(String(b.date));
        if (dateCmp !== 0) return dateCmp;
        return (Number(tx.installmentNumber) || 1) - (Number(b.installmentNumber) || 1);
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
                  data-id="${tx.id}"
                  ${isPaid ? 'disabled' : ''}
                  style="padding: 6px 12px; font-size: 0.82rem;"
                >
                  ${isPaid ? 'Pago' : 'Pagar parcela'}
                </button>
                <button
                  type="button"
                  class="btn-secondary delete-installment-btn"
                  data-id="${tx.id}"
                  title="Excluir parcela"
                  aria-label="Excluir parcela"
                  style="padding: 6px 10px; font-size: 0.85rem; line-height: 1;"
                >
                  🗑️
                </button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('.pay-installment-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = state.transactions.find((t) => t.id === btn.dataset.id);
        if (!target) return;
        target.isPaid = true;
        target.paidInstallments = Number(target.totalInstallments) || 1;
        saveState();
        renderInstallments();
        renderTransactions();
        renderDashboard();
      });
    });

    listEl.querySelectorAll('.delete-installment-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        deleteTransactionById(btn.dataset.id);
      });
    });
  }function renderGoals() {
    const grid = document.getElementById('goals-list');
    if (!grid) return;

    if (!state.goals.length) {
      grid.innerHTML =
        '<p style="color: var(--text-secondary); font-size: 0.9rem;">Nenhuma meta salva ainda.</p>';
      return;
    }

    grid.innerHTML = state.goals
      .map((goal) => {
        return `
          <div class="card" style="margin: 0;">
            <h3 style="font-size: 1rem; margin-bottom: 6px;">${escapeHtml(goal.title)}</h3>
            <p style="color: var(--text-secondary); font-size: 0.9rem; margin-bottom: 10px;">Meta: <strong>${formatBRL(goal.target)}</strong></p>
            <button type="button" class="btn-secondary delete-goal-btn" data-id="${goal.id}" style="padding: 4px 10px; font-size: 0.78rem;">Remover</button>
          </div>
        `;
      })
      .join('');

    grid.querySelectorAll('.delete-goal-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.goals = state.goals.filter((g) => g.id !== btn.dataset.id);
        saveState();
        renderGoals();
        renderDashboard();
      });
    });
  }

  function renderSubscriptionBanner() {
    const bannerText = document.getElementById('trial-status-text');
    if (!bannerText) return;
    if (state.subscription && state.subscription.planName) {
      bannerText.textContent = `Plano ativo: ${state.subscription.planName} — Vencimento: ${formatDateBR(state.subscription.expiresAt)}.`;
    } else {
      bannerText.textContent = 'Teste grátis de 7 dias disponível para ativação.';
    }
  }

  async function submitCheckout({ mode, planName, isTrial }) {
    const emailInput = document.getElementById('login-email') || document.getElementById('reg-email');
    const phoneInput = document.getElementById('reg-phone');
    const nameInput = document.getElementById('reg-name');

    const payload = {
      name: (nameInput && nameInput.value.trim()) || (state.session && state.session.name) || 'Cliente',
      email: (emailInput && emailInput.value.trim()) || (state.session && state.session.email) || 'cliente@exemplo.com',
      phone: (phoneInput && phoneInput.value.trim()) || (state.session && state.session.phone) || '11999999999',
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
      alert('Falha de comunicação com o servidor ao registrar assinatura.');
    }
  }

  function addTransaction(txData) {
    const totalInstallments = Math.max(1, parseInt(txData.totalInstallments, 10) || 1);
    const baseDate = txData.date || todayISO();
    const baseAmount = Number(txData.amount) || 0;
    const baseId = String(Date.now());

    if (totalInstallments > 1) {
      const groupId = `grp_${baseId}`;
      const rawPerInstallment = baseAmount / totalInstallments;
      const perInstallment = Math.round(rawPerInstallment * 100) / 100;
      const remainder = Math.round((baseAmount - perInstallment * totalInstallments) * 100) / 100;

      const createdInstallments = [];
      for (let i = 0; i < totalInstallments; i += 1) {
        const installmentAmount = i === totalInstallments - 1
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

  function parseBRLNumber(raw) {
    if (!raw) return 0;
    const cleaned = String(raw).replace(/\s+/g, '');
    if (cleaned.includes(',') && cleaned.includes('.')) {
      return parseFloat(cleaned.replace(/\./g, '').replace(',', '.'));
    }
    if (cleaned.includes(',')) {
      return parseFloat(cleaned.replace(',', '.'));
    }
    return parseFloat(cleaned);
  }

  const PT_NUMBER_WORDS = {
    um: 1, uma: 1,
    dois: 2, duas: 2,
    tres: 3, três: 3,
    quatro: 4,
    cinco: 5,
    seis: 6, meia: 6,
    sete: 7,
    oito: 8,
    nove: 9,
    dez: 10,
    onze: 11,
    doze: 12,
    treze: 13,
    quatorze: 14, catorze: 14,
    quinze: 15,
    dezesseis: 16, dezasseis: 16,
    dezessete: 17, dezassete: 17,
    dezoito: 18,
    dezenove: 19, dezanove: 19,
    vinte: 20,
    trinta: 30,
    quarenta: 40,
    cinquenta: 50, cinquenta_e: 50,
    sessenta: 60,
    setenta: 70,
    oitenta: 80,
    noventa: 90,
    cem: 100, cento: 100,
    duzentos: 200, duzentas: 200,
    trezentos: 300, trezentas: 300,
    quatrocentos: 400, quatrocentas: 400,
    quinhentos: 500, quinhentas: 500,
    seiscentos: 600, seiscentas: 600,
    setecentos: 700, setecentas: 700,
    oitocentos: 800, oitocentas: 800,
    novecentos: 900, novecentas: 900,
    mil: 1000
  };

  function replacePortugueseNumberWords(inputText) {
    const tokens = String(inputText || '').split(/(\s+|[.,!?;:])/);
    const result = [];
    let i = 0;

    while (i < tokens.length) {
      const token = tokens[i];
      const lower = token.toLowerCase();

      if (PT_NUMBER_WORDS[lower] !== undefined) {
        let sum = 0;
        let currentGroup = 0;
        let consumedAny = false;
        let j = i;

        while (j < tokens.length) {
          const t = tokens[j];
          const l = t.toLowerCase();

          if (/^\s+$/.test(t)) {
            j += 1;
            continue;
          }
          if (l === 'e') {
            j += 1;
            continue;
          }

          const val = PT_NUMBER_WORDS[l];
          if (val === undefined) break;

          consumedAny = true;
          if (val === 1000) {
            currentGroup = (currentGroup || 1) * 1000;
            sum += currentGroup;
            currentGroup = 0;
          } else {
            currentGroup += val;
          }
          j += 1;
        }

        if (consumedAny) {
          const totalNumber = sum + currentGroup;
          if (totalNumber > 0) {
            result.push(String(totalNumber));
            i = j;
            continue;
          }
        }
      }

      result.push(token);
      i += 1;
    }

    return result.join('');
  }

  function parseSpokenTransaction(transcript) {
    const normalizedTranscript = replacePortugueseNumberWords(transcript);
    const text = String(normalizedTranscript || '').toLowerCase().trim();

    let type = 'expense';
    if (/\b(entrada|recebi|receita|salario|salário|ganhei|pix recebido|cliente pagou)\b/i.test(text)) {
      type = 'income';
    } else if (/\b(investimento|investir|aporte|poupanca|poupança|acoes|ações|tesouro|cdb)\b/i.test(text)) {
      type = 'investment';
    }

    let category = type === 'income' ? 'Salário' : 'Outros';
    if (/\b(mercado|supermercado|restaurante|padaria|lanche|comida|ifood|acougue|açougue|feira)\b/i.test(text)) {
      category = 'Alimentação';
    } else if (/\b(aluguel|condominio|condomínio|luz|energia|agua|água|internet|moradia|gas|gás)\b/i.test(text)) {
      category = 'Moradia';
    } else if (/\b(gasolina|combustivel|combustível|uber|99|onibus|ônibus|metro|metrô|carro|oficina|estacionamento)\b/i.test(text)) {
      category = 'Veículo';
    } else if (/\b(farmacia|farmácia|medico|médico|saude|saúde|hospital|dentista|exame|remedio|remédio)\b/i.test(text)) {
      category = 'Saúde';
    } else if (/\b(salario|salário|pagamento|freela|freelancer|comissao|comissão)\b/i.test(text)) {
      category = 'Salário';
    } else if (/\b(investimento|investir|aporte|poupanca|poupança|reserva|cdb|acoes|ações)\b/i.test(text)) {
      category = 'Investimentos';
    }

    let totalInstallments = 1;
    const installmentsMatch = text.match(/\b(\d{1,2})\s*(?:x|vezes|parcelas?)\b/i);
    if (installmentsMatch) {
      const num = parseInt(installmentsMatch[1], 10);
      if (Number.isFinite(num) && num > 1 && num <= 60) {
        totalInstallments = num;
      }
    }

    const textWithoutInstallments = text.replace(/\b\d{1,2}\s*(?:x|vezes|parcelas?)\b/gi, ' ');

    let amount = 0;
    const currencyMatch = textWithoutInstallments.match(/r\$\s*(\d+(?:[.,]\d{1,2})?)/i);
    if (currencyMatch) {
      amount = parseBRLNumber(currencyMatch[1]);
    } else {
      const wordAmountMatch = textWithoutInstallments.match(/(\d+(?:[.,]\d{1,2})?)\s*(?:reais|real|conto)\b/i);
      if (wordAmountMatch) {
        amount = parseBRLNumber(wordAmountMatch[1]);
      } else {
        const contextAmountMatch = textWithoutInstallments.match(/(?:custou|valor(?:\s+de)?|no\s+valor(?:\s+de)?|de|por)\s+(\d+(?:[.,]\d{1,2})?)\b/i);
        if (contextAmountMatch) {
          amount = parseBRLNumber(contextAmountMatch[1]);
        } else {
          const fallbackNumber = textWithoutInstallments.match(/\b(\d+(?:[.,]\d{1,2})?)\b/);
          if (fallbackNumber) {
            amount = parseBRLNumber(fallbackNumber[1]);
          }
        }
      }
    }

    const cleanDesc = String(normalizedTranscript || '')
      .replace(/r\$\s*\d+(?:[.,]\d{1,2})?/gi, '')
      .replace(/\b\d+(?:[.,]\d{1,2})?\s*(?:reais|real|conto)\b/gi, '')
      .replace(/\b\d{1,2}\s*(?:x|vezes|parcelas?)\b/gi, '')
      .replace(/\b(custou|no valor de|valor de|valor|de|por|em)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const description = cleanDesc
      ? cleanDesc.charAt(0).toUpperCase() + cleanDesc.slice(1)
      : 'Lançamento por Voz';

    return {
      description,
      amount: Number.isFinite(amount) && amount > 0 ? amount : 0,
      date: todayISO(),
      type,
      category,
      totalInstallments
    };
  }

  function syncFormWithTransaction(txData) {
    const descInput = document.getElementById('description');
    const amountInput = document.getElementById('amount');
    const dateInput = document.getElementById('date');
    const typeSelect = document.getElementById('type');
    const categorySelect = document.getElementById('category');
    const installmentsInput = document.getElementById('installments');

    if (descInput) descInput.value = txData.description;
    if (amountInput && txData.amount > 0) amountInput.value = String(txData.amount);
    if (dateInput) dateInput.value = txData.date || todayISO();
    if (typeSelect) typeSelect.value = txData.type;
    if (categorySelect && Array.from(categorySelect.options).some((opt) => opt.value === txData.category)) {
      categorySelect.value = txData.category;
    }
    if (installmentsInput) installmentsInput.value = String(txData.totalInstallments || 1);
  }

  function resetTransactionFormAndVoiceBox(resultBox, transcriptEl) {
    const txForm = document.getElementById('transaction-form');
    if (txForm) txForm.reset();

    const dateInput = document.getElementById('date');
    if (dateInput) dateInput.value = todayISO();

    if (resultBox) resultBox.style.display = 'none';
    if (transcriptEl) transcriptEl.textContent = '';
  }

  function setupVoice() {
    const recordBtn = document.getElementById('start-record-btn');
    const wavesEl = document.getElementById('voice-waves');
    const resultBox = document.getElementById('voice-result');
    const transcriptEl = document.getElementById('voice-transcript');

    if (!recordBtn) return;

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      recordBtn.addEventListener('click', () => {
        notifyUser('Reconhecimento de voz não suportado neste navegador.');
      });
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'pt-BR';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    function setRecordingState(active) {
      state.isRecording = active;
      recordBtn.classList.toggle('recording', active);
      if (wavesEl) {
        wavesEl.classList.toggle('active', active);
      }
    }

    recordBtn.addEventListener('click', () => {
      if (state.isRecording) {
        recognition.stop();
        return;
      }
      setRecordingState(true);
      notifyUser('Ouvindo... fale seu lançamento.');
      recognition.start();
    });

    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      if (resultBox && transcriptEl) {
        resultBox.style.display = 'block';
        transcriptEl.textContent = transcript;
      }

      const txData = parseSpokenTransaction(transcript);
      syncFormWithTransaction(txData);

      if (!txData.amount || txData.amount <= 0) {
        notifyUser(`Ouvi "${transcript}", mas não identifiquei o valor. Complete-o para salvar.`);
        return;
      }

      addTransaction(txData);
      resetTransactionFormAndVoiceBox(resultBox, transcriptEl);

      const parcelaTxt = txData.totalInstallments > 1 ? ` (${txData.totalInstallments}x)` : '';
      notifyUser(`Lançado automaticamente: ${txData.description} — ${formatBRL(txData.amount)}${parcelaTxt} [${txData.category}]`);
    };

    recognition.onend = () => {
      setRecordingState(false);
    };

    recognition.onerror = () => {
      setRecordingState(false);
      notifyUser('Não foi possível capturar o áudio.');
    };
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '"');
  }

  function bindEvents() {
    document.querySelectorAll('.nav-item[data-section]').forEach((btn) => {
      btn.addEventListener('click', () => {
        showSection(btn.dataset.section);
      });
    });

    const toggleBalanceBtn = document.getElementById('toggle-balance-btn');
    if (toggleBalanceBtn) {
      toggleBalanceBtn.addEventListener('click', () => {
        state.hideBalance = !state.hideBalance;
        saveState();
        renderDashboard();
      });
    }

    const txForm = document.getElementById('transaction-form');
    if (txForm) {
      txForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const desc = document.getElementById('description').value.trim();
        const amount = parseFloat(document.getElementById('amount').value);
        const date = document.getElementById('date').value || todayISO();
        const type = document.getElementById('type').value;
        const category = document.getElementById('category').value;
        const installmentsRaw = parseInt(document.getElementById('installments').value, 10);
        const totalInstallments = Number.isFinite(installmentsRaw) && installmentsRaw > 1 ? installmentsRaw : 1;

        if (!desc || !Number.isFinite(amount) || amount <= 0) return;

        addTransaction({
          description: desc,
          amount,
          date,
          type,
          category,
          totalInstallments
        });

        txForm.reset();
        const dateInput = document.getElementById('date');
        if (dateInput) dateInput.value = todayISO();
      });
    }

    const startFilter = document.getElementById('filter-start-date');
    const endFilter = document.getElementById('filter-end-date');
    const clearFilterBtn = document.getElementById('clear-filter-btn');
    const printBtn = document.getElementById('print-report-btn');

    if (startFilter) {
      startFilter.addEventListener('change', () => {
        state.filterStartDate = startFilter.value;
        renderTransactions();
      });
    }
    if (endFilter) {
      endFilter.addEventListener('change', () => {
        state.filterEndDate = endFilter.value;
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
    if (printBtn) {
      printBtn.addEventListener('click', () => window.print());
    }

    const goalForm = document.getElementById('goal-form');
    if (goalForm) {
      goalForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const title = document.getElementById('goal-title').value.trim();
        const target = parseFloat(document.getElementById('goal-target').value);
        if (!title || !Number.isFinite(target) || target <= 0) return;

        state.goals.push({
          id: String(Date.now()),
          title,
          target
        });

        saveState();
        goalForm.reset();
        renderGoals();
        renderDashboard();
      });
    }

    const trialBtn = document.getElementById('start-trial-7d-btn');
    if (trialBtn) {
      trialBtn.addEventListener('click', () => {
        submitCheckout({
          mode: 'trial',
          planName: 'Teste Gratuito (7 dias)',
          isTrial: true
        });
      });
    }

    const confirmCardBtn = document.getElementById('confirm-card-btn');
    if (confirmCardBtn) {
      confirmCardBtn.addEventListener('click', () => {
        const selectedPlan = document.querySelector('input[name="plan"]:checked');
        const planValue = selectedPlan ? selectedPlan.value : 'mensal';
        submitCheckout({
          mode: 'upgrade',
          planName: planValue === 'anual' ? 'Plano Anual' : 'Plano Mensal',
          isTrial: false
        });
      });
    }

    const copyPixBtn = document.getElementById('copy-pix-btn');
    const pixInput = document.getElementById('pix-key-input');
    if (copyPixBtn && pixInput) {
      copyPixBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(pixInput.value);
          alert('Chave Pix copiada!');
        } catch {
          pixInput.select();
          document.execCommand('copy');
          alert('Chave Pix copiada!');
        }
      });
    }

    const scanBtn = document.getElementById('scan-receipt-btn');
    if (scanBtn) {
      scanBtn.addEventListener('click', () => {
        alert('Leitura de comprovante em breve.');
      });
    }

    const showRegBtn = document.getElementById('show-register-btn');
    const showLogBtn = document.getElementById('show-login-btn');
    const logForm = document.getElementById('login-form');
    const regForm = document.getElementById('register-form');

    if (showRegBtn && logForm && regForm) {
      showRegBtn.addEventListener('click', () => {
        logForm.style.display = 'none';
        regForm.style.display = 'block';
      });
    }
    if (showLogBtn && logForm && regForm) {
      showLogBtn.addEventListener('click', () => {
        regForm.style.display = 'none';
        logForm.style.display = 'block';
      });
    }
    if (logForm) {
      logForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const email = document.getElementById('login-email').value.trim();
        state.session = { email, name: email.split('@')[0] || 'Usuário' };
        saveState();
        renderAuthVisibility();
      });
    }
    if (regForm) {
      regForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = document.getElementById('reg-name').value.trim();
        const email = document.getElementById('reg-email').value.trim();
        const phone = document.getElementById('reg-phone').value.trim();
        state.session = { name, email, phone };
        saveState();
        renderAuthVisibility();
        submitCheckout({
          mode: 'trial',
          planName: 'Teste Gratuito (7 dias)',
          isTrial: true
        });
      });
    }

    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', () => {
        state.session = null;
        saveState();
        renderAuthVisibility();
      });
    }
  }

  function renderAll() {
    renderAuthVisibility();
    renderDashboard();
    renderTransactions();
    renderInstallments();
    renderGoals();
    renderSubscriptionBanner();
  }

  document.addEventListener('DOMContentLoaded', () => {
    loadState();
    const dateInput = document.getElementById('date');
    if (dateInput && !dateInput.value) {
      dateInput.value = todayISO();
    }
    bindEvents();
    setupVoice();
    renderAll();
    showSection(state.activeSection || 'dashboard-section');
  });
})();