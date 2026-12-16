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

  // Navegação entre seções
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

  // Cálculo e renderização do Dashboard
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
    });

    const maxAbs = Math.max(100, ...points.map((p) => Math.abs(p.value)));
    const barsHtml = points
      .slice(-8)
      .map((pt) => {
        const heightPct = Math.max(8, Math.round((Math.abs(pt.value) / maxAbs) * 100));
        const color = pt.value >= 0 ? '#10b981' : '#ef4444';
        return `
          <div style="flex: 1; min-width: 46px; display: flex; flex-direction: column; align-items: center; gap: 6px;">
            <span style="font-size: 0.72rem; color: var(--text-secondary);">${formatBRL(pt.value)}</span>
            <div style="width: 100%; height: 110px; display: flex; align-items: flex-end; background: rgba(255,255,255,0.04); border-radius: 6px; padding: 3px;">
              <div style="width: 100%; height: ${heightPct}%; background: ${color}; border-radius: 4px; transition: height 0.2s ease;"></div>
            </div>
            <span style="font-size: 0.72rem; color: var(--text-secondary);">${pt.date}</span>
          </div>
        `;
      })
      .join('');

    container.innerHTML = `<div style="display: flex; align-items: flex-end; gap: 10px; overflow-x: auto; padding-top: 6px;">${barsHtml}</div>`;
  }

  // Lançamentos
  function getFilteredTransactions() {
    return state.transactions.filter((tx) => {
      if (state.filterStartDate && tx.date < state.filterStartDate) return false;
      if (state.filterEndDate && tx.date > state.filterEndDate) return false;
      return true;
    });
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
          tx.totalInstallments && tx.totalInstallments > 1
            ? ` (${tx.paidInstallments || 0}/${tx.totalInstallments}x)`
            : '';
        return `
          <tr>
            <td>${formatDateBR(tx.date)}</td>
            <td>${escapeHtml(tx.description)}${parcelaInfo}</td>
            <td>${escapeHtml(tx.category || 'Outros')}</td>
            <td>${typeLabels[tx.type] || 'Saída'}</td>
            <td>${formatBRL(tx.amount)}</td>
            <td class="no-print">
              <button type="button" class="btn-secondary delete-tx-btn" data-id="${tx.id}" style="padding: 4px 10px; font-size: 0.78rem;">Excluir</button>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('.delete-tx-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.id;
        state.transactions = state.transactions.filter((item) => item.id !== id);
        saveState();
        renderAll();
      });
    });
  }

  // Parcelados
  function renderInstallments() {
    const listEl = document.getElementById('installments-list');
    if (!listEl) return;

    const items = state.transactions.filter((tx) => Number(tx.totalInstallments) > 1);
    if (!items.length) {
      listEl.innerHTML =
        '<p style="color: var(--text-secondary); font-size: 0.9rem;">Nenhuma compra parcelada cadastrada. Informe 2 ou mais parcelas ao criar um lançamento.</p>';
      return;
    }

    listEl.innerHTML = items
      .map((tx) => {
        const total = Number(tx.totalInstallments) || 1;
        const paid = Math.min(total, Number(tx.paidInstallments) || 0);
        const remainingInstallments = Math.max(0, total - paid);
        const installmentValue = (Number(tx.amount) || 0) / total;
        const remainingAmount = installmentValue * remainingInstallments;

        return `
          <div class="card" style="margin: 0;">
            <h3 style="margin-bottom: 6px; font-size: 1rem;">${escapeHtml(tx.description)}</h3>
            <p style="color: var(--text-secondary); font-size: 0.85rem; margin-bottom: 10px;">
              Total: <strong>${formatBRL(tx.amount)}</strong> (${total}x de ${formatBRL(installmentValue)})
            </p>
            <p style="font-size: 0.88rem; margin-bottom: 12px;">
              Restam: <strong>${remainingInstallments} parcela(s)</strong> — <strong>${formatBRL(remainingAmount)}</strong>
            </p>
            <button
              type="button"
              class="btn-primary pay-installment-btn"
              data-id="${tx.id}"
              ${remainingInstallments === 0 ? 'disabled' : ''}
            >
              ${remainingInstallments === 0 ? 'Quitado' : 'Pagar 1 Parcela'}
            </button>
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('.pay-installment-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.id;
        const target = state.transactions.find((t) => t.id === id);
        if (!target) return;
        const total = Number(target.totalInstallments) || 1;
        const paid = Number(target.paidInstallments) || 0;
        if (paid < total) {
          target.paidInstallments = paid + 1;
          saveState();
          renderInstallments();
          renderTransactions();
        }
      });
    });
  }

  // Metas
  function renderGoals() {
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

  // Planos e API de assinaturas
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

  // Voz (Web Speech API quando disponível)
  function setupVoice() {
    const recordBtn = document.getElementById('start-record-btn');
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

    recordBtn.addEventListener('click', () => {
      if (state.isRecording) {
        recognition.stop();
        return;
      }
      state.isRecording = true;
      notifyUser('Ouvindo... fale seu lançamento.');
      recognition.start();
    });

    recognition.onresult = (event) => {
      const text = event.results[0][0].transcript;
      if (resultBox && transcriptEl) {
        resultBox.style.display = 'block';
        transcriptEl.textContent = text;
      }
      const descInput = document.getElementById('description');
      if (descInput && !descInput.value) {
        descInput.value = text;
      }
      notifyUser(`Capturado: "${text}"`);
    };

    recognition.onend = () => {
      state.isRecording = false;
    };

    recognition.onerror = () => {
      state.isRecording = false;
      notifyUser('Não foi possível capturar o áudio.');
    };
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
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

        state.transactions.unshift({
          id: String(Date.now()),
          description: desc,
          amount,
          date,
          type,
          category,
          totalInstallments,
          paidInstallments: 0
        });

        saveState();
        txForm.reset();
        const dateInput = document.getElementById('date');
        if (dateInput) dateInput.value = todayISO();
        renderAll();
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