(() => {
  'use strict';

  const STORAGE_KEY = 'meu_financeiro_state_v1';
  const GEMINI_KEY_STORAGE = 'meu_financeiro_gemini_key_v1';
  const SUBSCRIPTION_ENDPOINT = '/api/subscriptions/checkout';
  const LGPD_OPT_OUT_ENDPOINT = '/api/subscriptions/opt-out';
  const LGPD_POLICY_VERSION = '2026.1-lgpd';
  const MAX_IMAGE_SIDE = 960;
  const JPEG_QUALITY = 0.68;
  const VOICE_CTA_TEXT = 'Toque no microfone e fale seus valores';

  const PLAN_RULES = {
    trial_7d: {
      id: 'trial_7d',
      label: 'Teste Grátis (7 dias)',
      durationDays: 7,
      alertDaysBefore: 1,
      alertOnDay: 6,
      channels: ['whatsapp', 'email'],
      summary: 'Aviso automático no 6º dia (1 dia antes do fim do teste de 7 dias).'
    },
    monthly: {
      id: 'monthly',
      label: 'Plano Mensal',
      durationDays: 30,
      alertDaysBefore: 2,
      alertOnDay: 28,
      channels: ['whatsapp', 'email'],
      summary: 'Aviso automático entre o 28º e 29º dia antes do vencimento mensal.'
    },
    annual: {
      id: 'annual',
      label: 'Plano Anual',
      durationDays: 365,
      alertDaysBefore: 7,
      alertOnDay: 358,
      channels: ['whatsapp', 'email'],
      summary: 'Aviso automático de renovação/vencimento próximo ao fim do ciclo anual.'
    }
  };

  const defaultState = {
    session: null,
    subscription: null,
    lgpdConsentLog: [],
    hideBalance: false,
    activeSection: 'dashboard-section',
    monthlyLimit: null, // Editável por cada usuário (sem valor pré-definido)
    filterStartDate: '',
    filterEndDate: '',
    isRecording: false,
    transactions: [],
    goals: [
      { id: 'g1', title: 'Reserva de Emergência', target: 10000 }
    ]
  };

  let state = {
    ...defaultState,
    lgpdConsentLog: [...defaultState.lgpdConsentLog],
    transactions: [...defaultState.transactions],
    goals: [...defaultState.goals]
  };

  let isProcessingReceipt = false;
  let lastReceiptSignature = '';
  let lastReceiptTimestamp = 0;
  let voiceStatusTimer = null;
  let pendingCheckoutPlanKey = null;

  function getGeminiApiKey() {
    if (
      typeof window.GEMINI_API_KEY === 'string' &&
      window.GEMINI_API_KEY.trim() &&
      window.GEMINI_API_KEY.trim() !== 'SUA_API_KEY'
    ) {
      return window.GEMINI_API_KEY.trim();
    }
    try {
      const saved = localStorage.getItem(GEMINI_KEY_STORAGE);
      if (saved && saved.trim()) return saved.trim();
    } catch (_) {}
    return '';
  }

  function setGeminiApiKey(key) {
    const clean = String(key || '').trim();
    window.GEMINI_API_KEY = clean;
    try {
      if (clean) {
        localStorage.setItem(GEMINI_KEY_STORAGE, clean);
      } else {
        localStorage.removeItem(GEMINI_KEY_STORAGE);
      }
    } catch (_) {}
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        state = {
          ...defaultState,
          lgpdConsentLog: [...defaultState.lgpdConsentLog],
          transactions: [...defaultState.transactions],
          goals: [...defaultState.goals]
        };
        return;
      }
      const parsed = JSON.parse(raw);
      state = {
        ...defaultState,
        ...parsed,
        subscription: parsed && typeof parsed.subscription === 'object' ? parsed.subscription : null,
        lgpdConsentLog: Array.isArray(parsed.lgpdConsentLog) ? parsed.lgpdConsentLog : [],
        transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
        goals: Array.isArray(parsed.goals) ? parsed.goals : [...defaultState.goals]
      };
    } catch (err) {
      console.error('Erro ao carregar estado:', err);
      state = {
        ...defaultState,
        lgpdConsentLog: [...defaultState.lgpdConsentLog],
        transactions: [...defaultState.transactions],
        goals: [...defaultState.goals]
      };
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.error('Erro ao salvar estado:', err);
    }
  }

  function formatBRL(value) {
    const num = Number(value) || 0;
    return num.toLocaleString('pt-BR', {
      style: 'currency',
      currency: 'BRL'
    });
  }

  function parseCurrencyInput(raw) {
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
    if (!raw) return 0;
    let cleaned = String(raw).trim().replace(/[^\d,.-]/g, '');
    if (!cleaned) return 0;

    const hasComma = cleaned.includes(',');
    const hasDot = cleaned.includes('.');

    if (hasComma && hasDot) {
      if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
        cleaned = cleaned.replace(/\./g, '').replace(',', '.');
      } else {
        cleaned = cleaned.replace(/,/g, '');
      }
    } else if (hasComma) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else if (hasDot) {
      const parts = cleaned.split('.');
      if (parts.length > 2) {
        const dec = parts.pop();
        cleaned = parts.join('') + '.' + dec;
      } else if (parts[1] && parts[1].length === 3 && parts[0].length <= 3) {
        cleaned = parts.join('');
      }
    }

    const parsed = parseFloat(cleaned);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function isLikelyYearOrDateFragment(val) {
    const num = Number(val);
    if (!Number.isFinite(num)) return false;
    const rounded = Math.round(num);
    if (Math.abs(num - rounded) < 0.0001 && rounded >= 1900 && rounded <= 2099) {
      return true;
    }
    return false;
  }

  function sanitizeReceiptAmount(val) {
    const num = Number(val);
    if (!Number.isFinite(num) || num <= 0) return null;
    if (isLikelyYearOrDateFragment(num)) return null;
    if (num >= 1000000) return null;
    return Number(num.toFixed(2));
  }

  function todayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function formatDateBR(dateStr) {
    if (!dateStr) return '-';
    const parts = String(dateStr).slice(0, 10).split('-');
    if (parts.length !== 3) return dateStr;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }

  function addDaysISO(dateStr, daysToAdd) {
    const base = String(dateStr || todayISO()).slice(0, 10);
    const [y, m, d] = base.split('-').map((n) => parseInt(n, 10));
    if (!y || !m || !d) return todayISO();
    const dt = new Date(Date.UTC(y, m - 1, d + Number(daysToAdd || 0)));
    const outY = dt.getUTCFullYear();
    const outM = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const outD = String(dt.getUTCDate()).padStart(2, '0');
    return `${outY}-${outM}-${outD}`;
  }

  function addMonthsISO(dateStr, monthsToAdd) {
    const base = String(dateStr || todayISO()).slice(0, 10);
    const [y, m, d] = base.split('-').map((n) => parseInt(n, 10));
    if (!y || !m || !d) return todayISO();

    const targetMonthIndex = m - 1 + monthsToAdd;
    const targetYear = y + Math.floor(targetMonthIndex / 12);
    const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
    const lastDayOfTargetMonth = new Date(targetYear, normalizedMonth + 1, 0).getDate();
    const clampedDay = Math.min(d, lastDayOfTargetMonth);

    return `${targetYear}-${String(normalizedMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizePhoneBR(rawPhone) {
    const digits = String(rawPhone || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
      return digits;
    }
    if (digits.length === 10 || digits.length === 11) {
      return `55${digits}`;
    }
    return digits;
  }

  function isValidPhoneBR(rawPhone) {
    const normalized = normalizePhoneBR(rawPhone);
    return /^55\d{10,11}$/.test(normalized);
  }

  function isValidEmail(rawEmail) {
    const clean = String(rawEmail || '').trim();
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean);
  }

  function maskEmailForUI(email) {
    const clean = String(email || '').trim();
    const parts = clean.split('@');
    if (parts.length !== 2) return '••••';
    const user = parts[0];
    const prefix = user.slice(0, 2);
    return `${prefix}${'•'.repeat(Math.max(2, user.length - 2))}@${parts[1]}`;
  }

  function maskPhoneForUI(phoneDigits) {
    const clean = String(phoneDigits || '').replace(/\D/g, '');
    if (clean.length < 4) return '••••';
    return `+${clean.slice(0, 2)} (••) •••••-${clean.slice(-4)}`;
  }

  function resetVoicePrompt() {
    if (voiceStatusTimer) {
      clearTimeout(voiceStatusTimer);
      voiceStatusTimer = null;
    }
    const promptEl =
      document.getElementById('voice-status') ||
      document.getElementById('voice-prompt') ||
      document.querySelector('[data-role="voice-prompt"]');
    if (promptEl) {
      promptEl.textContent = VOICE_CTA_TEXT;
    }
    const resultBox = document.getElementById('voice-result');
    if (resultBox) {
      resultBox.style.display = 'none';
    }
  }

  function notifyUser(message, autoResetMs = 3500) {
    const statusEl =
      document.getElementById('voice-status') ||
      document.getElementById('voice-prompt') ||
      document.getElementById('status-message') ||
      document.querySelector('[data-role="voice-status"]');

    if (voiceStatusTimer) {
      clearTimeout(voiceStatusTimer);
      voiceStatusTimer = null;
    }

    if (statusEl) {
      statusEl.textContent = message;
      if (autoResetMs > 0) {
        voiceStatusTimer = setTimeout(() => {
          resetVoicePrompt();
        }, autoResetMs);
      }
    }
    console.log('[Meu Financeiro]', message);
  }

  function getHideBalanceButton() {
    return (
      document.getElementById('toggle-balance-btn') ||
      document.getElementById('toggle-hide-balance-btn') ||
      document.getElementById('hide-balance-btn') ||
      document.querySelector('[data-action="toggle-hide-balance"]')
    );
  }

  function toggleHideBalanceVisual(btnEl) {
    const btn = btnEl || getHideBalanceButton();
    if (!btn) return;
    btn.classList.toggle('is-hidden-balance', Boolean(state.hideBalance));
    btn.setAttribute('aria-pressed', state.hideBalance ? 'true' : 'false');
    btn.setAttribute(
      'title',
      state.hideBalance ? 'Mostrar valores do saldo' : 'Ocultar valores do saldo'
    );
  }

  function showSection(sectionId) {
    const targetId = sectionId || 'dashboard-section';
    state.activeSection = targetId;
    saveState();

    const sections = document.querySelectorAll('.app-section');
    sections.forEach((sec) => {
      const isTarget = sec.id === targetId;
      sec.classList.toggle('active', isTarget);
      sec.style.display = isTarget ? 'flex' : 'none';
    });

    const navButtons = document.querySelectorAll('.nav-item[data-section]');
    navButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.section === targetId);
    });

    if (targetId === 'installments-section') {
      renderInstallments();
    } else if (targetId === 'goals-section') {
      renderGoals();
    } else if (targetId === 'history-section' || targetId === 'transactions-section') {
      renderTransactions();
    } else if (targetId === 'subscriptions-section' || targetId === 'plans-section') {
      renderSubscriptionsSection();
    } else if (targetId === 'dashboard-section') {
      renderDashboard();
    }
  }

  function renderAuthVisibility() {
    const authBox = document.getElementById('auth-screen') || document.getElementById('auth-container');
    const appBox = document.getElementById('app-screen') || document.getElementById('app-container');

    if (authBox) authBox.style.display = 'none';
    if (appBox) appBox.style.display = 'flex';
  }

  function computeSummary() {
    let income = 0;
    let expense = 0;
    let investment = 0;

    for (const tx of state.transactions) {
      const amt = Number(tx.amount) || 0;
      if (tx.type === 'income') {
        income += amt;
      } else if (tx.type === 'investment') {
        investment += amt;
      } else {
        expense += amt;
      }
    }

    const balance = income - expense - investment;
    return { income, expense, investment, balance };
  }

  // Cria controle inline para o usuário editar a receita de referência mensal
  function ensureEditableMonthlyLimitControl() {
    const alertMsg = document.getElementById('monthly-alert-message');
    if (!alertMsg) return;

    let wrapper = document.getElementById('editable-monthly-limit-wrap');
    if (!wrapper) {
      wrapper = document.createElement('div');
      wrapper.id = 'editable-monthly-limit-wrap';
      wrapper.style.cssText =
        'display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 8px;';

      wrapper.innerHTML = `
        <input
          id="monthly-limit-input"
          type="text"
          inputmode="decimal"
          placeholder="Definir receita mensal (ex: 5000)"
          style="flex: 1; min-width: 170px; max-width: 240px; padding: 6px 10px; border-radius: 8px; border: 1px solid rgba(148,163,184,0.3); background: rgba(15,23,42,0.55); color: #f8fafc; font-size: 0.85rem;"
        />
        <button
          id="save-monthly-limit-btn"
          type="button"
          style="padding: 6px 12px; border-radius: 8px; border: none; background: #2563eb; color: #fff; font-size: 0.82rem; font-weight: 600; cursor: pointer;"
        >
          Salvar receita
        </button>
      `;

      alertMsg.insertAdjacentElement('afterend', wrapper);

      const inputEl = document.getElementById('monthly-limit-input');
      const saveBtn = document.getElementById('save-monthly-limit-btn');

      const handleSaveLimit = () => {
        const parsed = parseCurrencyInput(inputEl ? inputEl.value : '');
        if (!Number.isFinite(parsed) || parsed <= 0) {
          state.monthlyLimit = null;
          if (inputEl) inputEl.value = '';
          notifyUser('Receita de referência removida.', 2500);
        } else {
          state.monthlyLimit = Number(parsed.toFixed(2));
          if (inputEl) inputEl.value = state.monthlyLimit.toFixed(2).replace('.', ',');
          notifyUser('Receita de referência salva!', 2500);
        }
        saveState();
        renderDashboard();
      };

      if (saveBtn) {
        saveBtn.addEventListener('click', handleSaveLimit);
      }
      if (inputEl) {
        inputEl.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            handleSaveLimit();
          }
        });
      }
    }

    const inputEl = document.getElementById('monthly-limit-input');
    if (inputEl && document.activeElement !== inputEl) {
      inputEl.value =
        state.monthlyLimit && Number(state.monthlyLimit) > 0
          ? Number(state.monthlyLimit).toFixed(2).replace('.', ',')
          : '';
    }
  }

  // Gráfico de Evolução do Saldo com degradê azul mais marcante
  function renderBalanceEvolutionChart() {
    const container = document.getElementById('balance-evolution-chart');
    if (!container) return;

    const sorted = [...state.transactions].sort((a, b) =>
      String(a.date || '').localeCompare(String(b.date || ''))
    );

    const points = [{ label: 'Início', value: 0 }];
    let running = 0;
    for (const tx of sorted) {
      const amt = Number(tx.amount) || 0;
      if (tx.type === 'income') {
        running += amt;
      } else {
        running -= amt;
      }
      const d = String(tx.date || '').slice(5, 10);
      const label = d ? `${d.slice(3, 5)}/${d.slice(0, 2)}` : '';
      points.push({ label, value: Number(running.toFixed(2)) });
    }

    if (points.length === 1) {
      points.push({ label: 'Hoje', value: 0 });
    }

    const width = 680;
    const height = 195;
    const padX = 36;
    const padTop = 22;
    const padBottom = 30;
    const innerW = width - padX * 2;
    const innerH = height - padTop - padBottom;

    const values = points.map((p) => p.value);
    let minVal = Math.min(...values, 0);
    let maxVal = Math.max(...values, 0);
    if (minVal === maxVal) {
      maxVal = minVal + 100;
    }
    const range = maxVal - minVal;

    const coords = points.map((p, idx) => {
      const x = padX + (idx / Math.max(1, points.length - 1)) * innerW;
      const y = padTop + (1 - (p.value - minVal) / range) * innerH;
      return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), ...p };
    });

    const linePath = coords
      .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`)
      .join(' ');

    const baselineY = padTop + innerH;
    const areaPath =
      `${linePath} L ${coords[coords.length - 1].x} ${baselineY} ` +
      `L ${coords[0].x} ${baselineY} Z`;

    const lastPt = coords[coords.length - 1];
    const maxLabel = state.hideBalance ? 'R$ ••••' : formatBRL(maxVal);
    const minLabel = state.hideBalance ? 'R$ ••••' : formatBRL(minVal);
    const lastLabel = state.hideBalance ? 'R$ ••••' : formatBRL(lastPt.value);

    const step = Math.max(1, Math.ceil(coords.length / 6));
    const xLabelsSvg = coords
      .filter((_, idx) => idx === 0 || idx === coords.length - 1 || idx % step === 0)
      .map(
        (c) =>
          `<text x="${c.x}" y="${height - 8}" text-anchor="middle" fill="#94a3b8" font-size="11">${escapeHtml(c.label)}</text>`
      )
      .join('');

    const dotsSvg = coords
      .map(
        (c) =>
          `<circle cx="${c.x}" cy="${c.y}" r="${c === lastPt ? 5 : 3.2}" fill="#93c5fd" stroke="#0f172a" stroke-width="1.6" />`
      )
      .join('');

    container.innerHTML = `
      <svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" preserveAspectRatio="none" style="display: block; overflow: visible;">
        <defs>
          <linearGradient id="blueAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#3b82f6" stop-opacity="0.72" />
            <stop offset="45%" stop-color="#2563eb" stop-opacity="0.38" />
            <stop offset="80%" stop-color="#1d4ed8" stop-opacity="0.16" />
            <stop offset="100%" stop-color="#0f172a" stop-opacity="0.02" />
          </linearGradient>
          <linearGradient id="blueLineGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#38bdf8" />
            <stop offset="50%" stop-color="#3b82f6" />
            <stop offset="100%" stop-color="#93c5fd" />
          </linearGradient>
        </defs>

        <line x1="${padX}" y1="${padTop}" x2="${width - padX}" y2="${padTop}" stroke="rgba(148,163,184,0.16)" stroke-dasharray="4 4" />
        <line x1="${padX}" y1="${baselineY}" x2="${width - padX}" y2="${baselineY}" stroke="rgba(148,163,184,0.22)" />

        <path d="${areaPath}" fill="url(#blueAreaGrad)" />
        <path d="${linePath}" fill="none" stroke="url(#blueLineGrad)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />

        ${dotsSvg}

        <text x="${padX}" y="${padTop - 6}" fill="#94a3b8" font-size="11">${escapeHtml(maxLabel)}</text>
        <text x="${padX}" y="${baselineY - 6}" fill="#94a3b8" font-size="11">${escapeHtml(minLabel)}</text>
        <text x="${width - padX}" y="${padTop - 6}" text-anchor="end" fill="#93c5fd" font-size="11" font-weight="700">Atual: ${escapeHtml(lastLabel)}</text>

        ${xLabelsSvg}
      </svg>
    `;
  }

  function renderDashboard() {
    const { income, expense, investment, balance } = computeSummary();
    const mask = (val) => (state.hideBalance ? 'R$ ••••' : formatBRL(val));

    const balanceEl = document.getElementById('balance-value');
    const incomeEl = document.getElementById('income-value');
    const expenseEl = document.getElementById('expense-value');
    const investmentEl = document.getElementById('investment-value');

    if (balanceEl) balanceEl.textContent = mask(balance);
    if (incomeEl) incomeEl.textContent = mask(income);
    if (expenseEl) expenseEl.textContent = mask(expense);
    if (investmentEl) investmentEl.textContent = mask(investment);

    const userLimit = Number(state.monthlyLimit) > 0 ? Number(state.monthlyLimit) : 0;
    const referenceBase = userLimit;
    const pct =
      referenceBase > 0
        ? Math.min(100, Math.max(0, Math.round((expense / referenceBase) * 100)))
        : 0;

    const limitBar = document.getElementById('monthly-consumption-bar');
    const limitLabel = document.getElementById('monthly-consumption-label');
    const alertMsg = document.getElementById('monthly-alert-message');

    if (limitBar) limitBar.style.width = `${pct}%`;
    if (limitLabel) {
      if (state.hideBalance) {
        limitLabel.textContent = '••% da receita';
      } else if (referenceBase > 0) {
        limitLabel.textContent = `${pct}% de ${formatBRL(referenceBase)}`;
      } else {
        limitLabel.textContent = 'Defina sua receita mensal';
      }
    }
    if (alertMsg) {
      if (state.hideBalance) {
        alertMsg.textContent = 'Valores ocultos no modo privacidade.';
      } else if (referenceBase <= 0) {
        alertMsg.textContent = 'Informe abaixo a sua receita mensal para acompanhar o consumo.';
      } else if (expense > referenceBase) {
        alertMsg.textContent = `Atenção: consumo acima da sua receita (${formatBRL(referenceBase)}).`;
      } else {
        alertMsg.textContent = `Receita de referência: ${formatBRL(referenceBase)}.`;
      }
    }

    ensureEditableMonthlyLimitControl();
    renderBalanceEvolutionChart();
  }

  function getFilteredTransactions() {
    return state.transactions.filter((tx) => {
      const txDate = String(tx.date || '').slice(0, 10);
      if (state.filterStartDate && txDate < state.filterStartDate) return false;
      if (state.filterEndDate && txDate > state.filterEndDate) return false;
      return true;
    });
  }

  function renderTransactions() {
    const tbody = document.getElementById('transactions-tbody');
    if (!tbody) return;

    const filtered = getFilteredTransactions();
    if (!filtered.length) {
      tbody.innerHTML =
        '<tr><td colspan="6" style="color: var(--text-secondary); padding: 14px;">Nenhum lançamento encontrado no período.</td></tr>';
      return;
    }

    const trashIconSvg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <polyline points="3 6 5 6 21 6"></polyline>
        <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path>
        <path d="M10 11v6"></path>
        <path d="M14 11v6"></path>
        <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path>
      </svg>
    `;

    tbody.innerHTML = filtered
      .map((tx) => {
        const isIncome = tx.type === 'income';
        const isInvestment = tx.type === 'investment';
        const sign = isIncome ? '+' : '-';
        const color = isIncome ? '#10b981' : isInvestment ? '#3b82f6' : '#ef4444';
        const typeLabel = isIncome ? 'Entrada' : isInvestment ? 'Investimento' : 'Saída';
        const instBadge =
          tx.totalInstallments && tx.totalInstallments > 1
            ? ` <span style="font-size: 0.78rem; color: var(--text-secondary);">(${tx.installmentNumber || 1}/${tx.totalInstallments}x)</span>`
            : '';
        const amountText = state.hideBalance ? `${sign} R$ ••••` : `${sign} ${formatBRL(tx.amount)}`;

        return `
          <tr data-id="${escapeHtml(tx.id)}">
            <td>${formatDateBR(tx.date)}</td>
            <td>${escapeHtml(tx.description)}${instBadge}</td>
            <td>${escapeHtml(tx.category || 'Outros')}</td>
            <td>${typeLabel}</td>
            <td style="color: ${color}; font-weight: 700; white-space: nowrap;">${amountText}</td>
            <td class="no-print">
              <button
                type="button"
                class="delete-tx-btn"
                data-delete-id="${escapeHtml(tx.id)}"
                title="Excluir lançamento"
                aria-label="Excluir lançamento"
                style="background: transparent; border: none; color: #94a3b8; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; padding: 5px; border-radius: 6px;"
              >${trashIconSvg}</button>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('.delete-tx-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idToDelete = btn.dataset.deleteId;
        state.transactions = state.transactions.filter((item) => item.id !== idToDelete);
        saveState();
        renderAll();
      });
    });
  }

  // Compras parceladas em linhas individuais, alinhadas à esquerda e ocupando toda a largura
  function renderInstallments() {
    const listEl = document.getElementById('installments-list');
    if (!listEl) return;

    listEl.style.width = '100%';
    listEl.style.margin = '0';
    listEl.style.padding = '0';
    listEl.style.display = 'block';
    listEl.style.textAlign = 'left';

    const installmentTxs = state.transactions
      .filter((tx) => Number(tx.totalInstallments) > 1)
      .sort((a, b) => {
        const dCmp = String(a.date || '').localeCompare(String(b.date || ''));
        if (dCmp !== 0) return dCmp;
        return (Number(a.installmentNumber) || 1) - (Number(b.installmentNumber) || 1);
      });

    if (!installmentTxs.length) {
      listEl.innerHTML =
        '<p style="color: var(--text-secondary); font-size: 0.9rem; margin: 0;">Nenhuma compra parcelada cadastrada.</p>';
      return;
    }

    const totalRemaining = installmentTxs
      .filter((tx) => !tx.isPaid)
      .reduce((acc, tx) => acc + (Number(tx.amount) || 0), 0);
    const paidCount = installmentTxs.filter((tx) => Boolean(tx.isPaid)).length;
    const totalCount = installmentTxs.length;

    const summaryHtml = `
      <div style="display: flex; justify-content: flex-start; align-items: center; flex-wrap: wrap; gap: 16px; width: 100%; margin-bottom: 10px; font-size: 0.85rem; color: var(--text-secondary);">
        <span>${paidCount}/${totalCount} parcelas pagas</span>
        <span>Restante: <strong style="color: #f8fafc;">${state.hideBalance ? 'R$ ••••' : formatBRL(totalRemaining)}</strong></span>
      </div>
    `;

    const rowsHtml = installmentTxs
      .map((tx) => {
        const num = Number(tx.installmentNumber) || 1;
        const total = Number(tx.totalInstallments) || 2;
        const paid = Boolean(tx.isPaid);
        const amountText = state.hideBalance ? 'R$ ••••' : formatBRL(tx.amount);

        return `
          <tr data-tx-id="${escapeHtml(tx.id)}" style="border-bottom: 1px solid rgba(148,163,184,0.14);">
            <td style="padding: 9px 10px 9px 0; text-align: left; white-space: nowrap;">${formatDateBR(tx.date)}</td>
            <td style="padding: 9px 10px; text-align: left;">
              <strong>${escapeHtml(tx.description)}</strong>
              <span style="font-size: 0.78rem; color: var(--text-secondary); margin-left: 4px;">${num}/${total}x</span>
            </td>
            <td style="padding: 9px 10px; text-align: left; white-space: nowrap; font-weight: 700;">${amountText}</td>
            <td style="padding: 9px 10px; text-align: left; white-space: nowrap;">
              <span style="font-size: 0.78rem; padding: 3px 8px; border-radius: 999px; background: ${paid ? 'rgba(16,185,129,0.16)' : 'rgba(245,158,11,0.16)'}; color: ${paid ? '#34d399' : '#fbbf24'};">
                ${paid ? 'Paga' : 'Pendente'}
              </span>
            </td>
            <td class="no-print" style="padding: 9px 0 9px 10px; text-align: left; white-space: nowrap;">
              <button
                type="button"
                class="toggle-installment-btn"
                data-tx-id="${escapeHtml(tx.id)}"
                style="padding: 5px 12px; border-radius: 7px; border: 1px solid ${paid ? 'rgba(148,163,184,0.35)' : '#10b981'}; background: ${paid ? 'transparent' : '#10b981'}; color: ${paid ? '#e2e8f0' : '#052e16'}; font-size: 0.8rem; font-weight: 700; cursor: pointer;"
              >
                ${paid ? 'Desfazer' : 'Pagar'}
              </button>
            </td>
          </tr>
        `;
      })
      .join('');

    listEl.innerHTML = `
      ${summaryHtml}
      <div style="width: 100%; overflow-x: auto;">
        <table style="width: 100%; border-collapse: collapse; font-size: 0.88rem; table-layout: auto; text-align: left;">
          <thead>
            <tr style="text-align: left; color: var(--text-secondary); border-bottom: 1px solid rgba(148,163,184,0.24);">
              <th style="padding: 8px 10px 8px 0; text-align: left; white-space: nowrap;">Vencimento</th>
              <th style="padding: 8px 10px; text-align: left;">Compra / Parcela</th>
              <th style="padding: 8px 10px; text-align: left; white-space: nowrap;">Valor</th>
              <th style="padding: 8px 10px; text-align: left; white-space: nowrap;">Status</th>
              <th class="no-print" style="padding: 8px 0 8px 10px; text-align: left; white-space: nowrap;">Ação</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;

    listEl.querySelectorAll('.toggle-installment-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const txId = btn.dataset.txId;
        const targetTx = state.transactions.find((t) => t.id === txId);
        if (targetTx) {
          targetTx.isPaid = !targetTx.isPaid;
          saveState();
          renderInstallments();
        }
      });
    });
  }// --- PLANOS, ASSINATURAS, CHECKOUT E CONFORMIDADE LGPD ---
  function resolvePlanKey(rawKey) {
    const k = String(rawKey || '').trim().toLowerCase();
    if (!k) return null;
    if (PLAN_RULES[k]) return k;
    if (k.includes('trial') || k.includes('teste') || k.includes('7')) return 'trial_7d';
    if (k.includes('month') || k.includes('mensal')) return 'monthly';
    if (k.includes('year') || k.includes('annual') || k.includes('anual')) return 'annual';
    return null;
  }

  function recordLgpdConsent({ action, channel, email, phone, planId, notes }) {
    const entry = {
      id: `lgpd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: action || 'consent_granted',
      legalBasis: 'consent_and_contract_execution_lgpd',
      purpose: 'expiration_and_renewal_notifications_whatsapp_email',
      policyVersion: LGPD_POLICY_VERSION,
      planId: planId || null,
      channel: channel || 'whatsapp_email',
      maskedEmail: email ? maskEmailForUI(email) : null,
      maskedPhone: phone ? maskPhoneForUI(phone) : null,
      notes: notes || '',
      timestamp: new Date().toISOString()
    };
    state.lgpdConsentLog.unshift(entry);
    if (state.lgpdConsentLog.length > 50) {
      state.lgpdConsentLog = state.lgpdConsentLog.slice(0, 50);
    }
    return entry;
  }

  function buildSubscriptionRecord({ planKey, email, phone, consentAccepted }) {
    const rule = PLAN_RULES[planKey] || PLAN_RULES.monthly;
    const startDate = todayISO();
    const expirationDate = addDaysISO(startDate, rule.durationDays);
    const alertDate = addDaysISO(startDate, rule.alertOnDay);
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPhone = normalizePhoneBR(phone);

    return {
      subscriptionId: `sub_${Date.now()}`,
      planId: rule.id,
      planLabel: rule.label,
      status: 'active_pending_backend_sync',
      startDate,
      alertDate,
      expirationDate,
      alertRuleSummary: rule.summary,
      contact: {
        email: cleanEmail,
        whatsapp: cleanPhone
      },
      notifications: {
        whatsappEnabled: Boolean(consentAccepted && cleanPhone),
        emailEnabled: Boolean(consentAccepted && cleanEmail),
        optedOut: false
      },
      lgpd: {
        consentGiven: Boolean(consentAccepted),
        consentTimestamp: new Date().toISOString(),
        policyVersion: LGPD_POLICY_VERSION,
        purpose: 'Notificação prévia de vencimento e renovação do plano via WhatsApp e e-mail',
        retentionNote: 'Dados mantidos enquanto a assinatura estiver ativa ou até solicitação de revogação/exclusão (LGPD).'
      }
    };
  }

  async function syncSubscriptionWithBackend(subscriptionRecord) {
    // Envia apenas os dados mínimos necessários para o back-end agendar os alertas via fila/API oficial
    const payload = {
      subscriptionId: subscriptionRecord.subscriptionId,
      planId: subscriptionRecord.planId,
      startDate: subscriptionRecord.startDate,
      alertDate: subscriptionRecord.alertDate,
      expirationDate: subscriptionRecord.expirationDate,
      contact: {
        email: subscriptionRecord.contact.email,
        whatsapp: subscriptionRecord.contact.whatsapp
      },
      notifications: subscriptionRecord.notifications,
      lgpd: subscriptionRecord.lgpd
    };

    try {
      const res = await fetch(SUBSCRIPTION_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        return { synced: false, reason: `HTTP_${res.status}` };
      }
      return { synced: true };
    } catch (err) {
      return { synced: false, reason: 'OFFLINE_OR_ENDPOINT_PENDING' };
    }
  }

  async function revokeLgpdNotificationConsent() {
    if (!state.subscription) {
      notifyUser('Nenhuma assinatura ativa para revogar alertas.', 3000);
      return;
    }

    const current = state.subscription;
    current.notifications = {
      whatsappEnabled: false,
      emailEnabled: false,
      optedOut: true,
      optedOutAt: new Date().toISOString()
    };
    current.lgpd.consentRevokedAt = new Date().toISOString();

    recordLgpdConsent({
      action: 'consent_revoked_opt_out',
      channel: 'whatsapp_email',
      email: current.contact && current.contact.email,
      phone: current.contact && current.contact.whatsapp,
      planId: current.planId,
      notes: 'Titular revogou consentimento para avisos de vencimento via WhatsApp/e-mail.'
    });

    saveState();

    try {
      await fetch(LGPD_OPT_OUT_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscriptionId: current.subscriptionId,
          optedOutAt: current.notifications.optedOutAt,
          policyVersion: LGPD_POLICY_VERSION
        })
      });
    } catch (_) {
      // Revogação local já registrada mesmo sem back-end online
    }

    renderSubscriptionsSection();
    notifyUser('Alertas por WhatsApp e e-mail desativados conforme LGPD.', 3500);
  }

  function clearLocalSubscriptionAndLogs() {
    const prevPlan = state.subscription ? state.subscription.planId : null;
    state.subscription = null;
    state.lgpdConsentLog = [];
    saveState();

    recordLgpdConsent({
      action: 'local_data_erased',
      planId: prevPlan,
      notes: 'Dados locais de assinatura e histórico de consentimento removidos pelo usuário.'
    });
    saveState();
    renderSubscriptionsSection();
    notifyUser('Dados locais da assinatura removidos.', 3000);
  }

  function openPlanCheckout(rawPlanKey) {
    const planKey = resolvePlanKey(rawPlanKey) || 'monthly';
    pendingCheckoutPlanKey = planKey;
    const rule = PLAN_RULES[planKey];

    const modalOrBox = document.getElementById('plan-checkout-modal') || document.getElementById('plan-checkout-panel');
    if (modalOrBox) {
      modalOrBox.style.display = 'block';
      modalOrBox.classList.remove('hidden');
    }

    const titleEl = document.getElementById('checkout-selected-plan-title');
    const ruleEl = document.getElementById('checkout-selected-plan-rule');
    const planInput = document.getElementById('checkout-plan-input');

    if (titleEl) titleEl.textContent = rule.label;
    if (ruleEl) ruleEl.textContent = rule.summary;
    if (planInput) planInput.value = planKey;

    const phoneInput =
      document.getElementById('checkout-phone') ||
      document.getElementById('checkout-whatsapp') ||
      document.querySelector('[data-checkout="phone"]');
    const emailInput =
      document.getElementById('checkout-email') ||
      document.querySelector('[data-checkout="email"]');
    const consentInput =
      document.getElementById('checkout-lgpd-consent') ||
      document.querySelector('[data-checkout="lgpd"]');

    if (state.subscription && state.subscription.contact) {
      if (phoneInput && !phoneInput.value) {
        phoneInput.value = state.subscription.contact.whatsapp || '';
      }
      if (emailInput && !emailInput.value) {
        emailInput.value = state.subscription.contact.email || '';
      }
    }
    if (consentInput) {
      // LGPD: consentimento nunca vem marcado automaticamente por padrão
      consentInput.checked = false;
    }

    if (phoneInput) {
      phoneInput.focus();
    } else {
      notifyUser(`Checkout ${rule.label}: informe telefone (WhatsApp) e e-mail com aceite LGPD.`, 4000);
    }
  }

  function closePlanCheckout() {
    pendingCheckoutPlanKey = null;
    const modalOrBox = document.getElementById('plan-checkout-modal') || document.getElementById('plan-checkout-panel');
    if (modalOrBox) {
      modalOrBox.style.display = 'none';
      modalOrBox.classList.add('hidden');
    }
  }

  async function handlePlanCheckoutSubmit(e) {
    if (e) e.preventDefault();

    const planInput = document.getElementById('checkout-plan-input');
    const planKey = resolvePlanKey((planInput && planInput.value) || pendingCheckoutPlanKey) || 'monthly';

    const phoneEl =
      document.getElementById('checkout-phone') ||
      document.getElementById('checkout-whatsapp') ||
      document.querySelector('[data-checkout="phone"]');
    const emailEl =
      document.getElementById('checkout-email') ||
      document.querySelector('[data-checkout="email"]');
    const consentEl =
      document.getElementById('checkout-lgpd-consent') ||
      document.querySelector('[data-checkout="lgpd"]');

    const rawPhone = phoneEl ? phoneEl.value : '';
    const rawEmail = emailEl ? emailEl.value : '';
    const consentAccepted = Boolean(consentEl && consentEl.checked);

    if (!isValidPhoneBR(rawPhone)) {
      notifyUser('Informe um número de WhatsApp válido com DDD (ex: 11999998888).', 4000);
      if (phoneEl) phoneEl.focus();
      return;
    }

    if (!isValidEmail(rawEmail)) {
      notifyUser('Informe um e-mail válido para receber o aviso de vencimento.', 4000);
      if (emailEl) emailEl.focus();
      return;
    }

    if (!consentAccepted) {
      notifyUser('É obrigatório marcar o consentimento LGPD para envio de avisos de vencimento.', 4500);
      if (consentEl) consentEl.focus();
      return;
    }

    const record = buildSubscriptionRecord({
      planKey,
      email: rawEmail,
      phone: rawPhone,
      consentAccepted: true
    });

    state.subscription = record;
    recordLgpdConsent({
      action: 'consent_granted_at_checkout',
      channel: 'whatsapp_email',
      email: record.contact.email,
      phone: record.contact.whatsapp,
      planId: record.planId,
      notes: `Aviso agendado para ${formatDateBR(record.alertDate)} (vencimento ${formatDateBR(record.expirationDate)}).`
    });
    saveState();

    const syncResult = await syncSubscriptionWithBackend(record);
    if (syncResult.synced) {
      record.status = 'active';
      saveState();
    }

    closePlanCheckout();
    renderSubscriptionsSection();
    notifyUser(
      `${record.planLabel} ativado! Aviso programado para ${formatDateBR(record.alertDate)}.`,
      4500
    );
  }

  // Garante uma interface funcional na aba de planos/assinaturas caso o HTML ainda não tenha todos os campos
  function ensureSubscriptionsUI() {
    const section =
      document.getElementById('subscriptions-section') ||
      document.getElementById('plans-section');
    if (!section) return;

    let host = document.getElementById('plans-lgpd-checkout-container');
    if (!host) {
      host = document.createElement('div');
      host.id = 'plans-lgpd-checkout-container';
      host.style.cssText = 'width: 100%; margin-top: 14px; display: flex; flex-direction: column; gap: 14px;';

      host.innerHTML = `
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px;">
          <div style="border: 1px solid rgba(148,163,184,0.22); border-radius: 12px; padding: 14px; background: rgba(15,23,42,0.45);">
            <div style="font-weight: 700; font-size: 1rem; margin-bottom: 4px;">Teste Grátis (7 dias)</div>
            <div style="font-size: 0.82rem; color: var(--text-secondary); margin-bottom: 12px;">Alerta automático no 6º dia antes do encerramento do teste.</div>
            <button type="button" data-plan="trial_7d" style="width: 100%; padding: 9px 12px; border-radius: 8px; border: none; background: #0ea5e9; color: #042f2e; font-weight: 700; cursor: pointer;">Escolher Teste 7 Dias</button>
          </div>
          <div style="border: 1px solid rgba(59,130,246,0.45); border-radius: 12px; padding: 14px; background: rgba(15,23,42,0.55);">
            <div style="font-weight: 700; font-size: 1rem; margin-bottom: 4px;">Plano Mensal</div>
            <div style="font-size: 0.82rem; color: var(--text-secondary); margin-bottom: 12px;">Alerta automático no 28º dia antes do vencimento mensal.</div>
            <button type="button" data-plan="monthly" style="width: 100%; padding: 9px 12px; border-radius: 8px; border: none; background: #2563eb; color: #fff; font-weight: 700; cursor: pointer;">Assinar Mensal</button>
          </div>
          <div style="border: 1px solid rgba(148,163,184,0.22); border-radius: 12px; padding: 14px; background: rgba(15,23,42,0.45);">
            <div style="font-weight: 700; font-size: 1rem; margin-bottom: 4px;">Plano Anual</div>
            <div style="font-size: 0.82rem; color: var(--text-secondary); margin-bottom: 12px;">Alerta automático antes do vencimento do ciclo anual.</div>
            <button type="button" data-plan="annual" style="width: 100%; padding: 9px 12px; border-radius: 8px; border: none; background: #1d4ed8; color: #fff; font-weight: 700; cursor: pointer;">Assinar Anual</button>
          </div>
        </div>

        <form id="plan-checkout-modal" style="display: none; border: 1px solid rgba(59,130,246,0.5); border-radius: 12px; padding: 16px; background: rgba(15,23,42,0.75); flex-direction: column; gap: 10px;">
          <input type="hidden" id="checkout-plan-input" value="monthly" />
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
            <strong id="checkout-selected-plan-title" style="font-size: 1rem;">Checkout do Plano</strong>
            <button type="button" id="cancel-plan-checkout-btn" style="background: transparent; border: 1px solid rgba(148,163,184,0.35); color: #cbd5e1; border-radius: 6px; padding: 4px 10px; font-size: 0.78rem; cursor: pointer;">Cancelar</button>
          </div>
          <p id="checkout-selected-plan-rule" style="margin: 0; font-size: 0.83rem; color: var(--text-secondary);"></p>

          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px;">
            <label style="display: flex; flex-direction: column; gap: 4px; font-size: 0.83rem;">
              <span>Telefone / WhatsApp com DDD *</span>
              <input id="checkout-phone" type="tel" required placeholder="(11) 99999-8888" style="padding: 8px 10px; border-radius: 8px; border: 1px solid rgba(148,163,184,0.3); background: rgba(2,6,23,0.65); color: #f8fafc;" />
            </label>
            <label style="display: flex; flex-direction: column; gap: 4px; font-size: 0.83rem;">
              <span>E-mail para notificações *</span>
              <input id="checkout-email" type="email" required placeholder="seu@email.com" style="padding: 8px 10px; border-radius: 8px; border: 1px solid rgba(148,163,184,0.3); background: rgba(2,6,23,0.65); color: #f8fafc;" />
            </label>
          </div>

          <label style="display: flex; align-items: flex-start; gap: 8px; font-size: 0.8rem; color: #cbd5e1; line-height: 1.4; cursor: pointer;">
            <input id="checkout-lgpd-consent" type="checkbox" required style="margin-top: 2px;" />
            <span>
              <strong>LGPD:</strong> Autorizo o uso do meu telefone (WhatsApp) e e-mail exclusivamente para receber alertas de vencimento e renovação do plano escolhido (6 dias no teste, 28 dias no mensal, anual), podendo revogar a qualquer momento sem custo.
            </span>
          </label>

          <button type="submit" id="confirm-plan-checkout-btn" style="align-self: flex-start; padding: 9px 16px; border-radius: 8px; border: none; background: #10b981; color: #052e16; font-weight: 700; cursor: pointer;">
            Confirmar e Ativar Avisos
          </button>
        </form>

        <div id="subscription-status-card" style="border: 1px solid rgba(148,163,184,0.2); border-radius: 12px; padding: 14px; background: rgba(15,23,42,0.4);"></div>
      `;

      section.appendChild(host);

      const cancelBtn = document.getElementById('cancel-plan-checkout-btn');
      if (cancelBtn) {
        cancelBtn.addEventListener('click', closePlanCheckout);
      }

      const checkoutForm = document.getElementById('plan-checkout-modal');
      if (checkoutForm) {
        checkoutForm.addEventListener('submit', handlePlanCheckoutSubmit);
      }
    }
  }

  function renderSubscriptionsSection() {
    ensureSubscriptionsUI();
    const card = document.getElementById('subscription-status-card');
    if (!card) return;

    const sub = state.subscription;
    if (!sub) {
      card.innerHTML = `
        <div style="font-size: 0.88rem; color: var(--text-secondary);">
          Nenhuma assinatura ativa no momento. Selecione <strong>Teste Grátis (7 dias)</strong>, <strong>Plano Mensal</strong> ou <strong>Plano Anual</strong> acima para configurar o checkout com alerta de vencimento e consentimento LGPD.
        </div>
      `;
      return;
    }

    const emailDisplay = state.hideBalance
      ? maskEmailForUI(sub.contact && sub.contact.email)
      : escapeHtml((sub.contact && sub.contact.email) || '-');
    const phoneDisplay = state.hideBalance
      ? maskPhoneForUI(sub.contact && sub.contact.whatsapp)
      : escapeHtml((sub.contact && sub.contact.whatsapp) || '-');

    const optedOut = Boolean(sub.notifications && sub.notifications.optedOut);
    const alertStatusText = optedOut
      ? 'Revogado pelo titular (LGPD)'
      : `Agendado para ${formatDateBR(sub.alertDate)} (WhatsApp e E-mail)`;

    card.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 8px;">
        <div>
          <strong style="font-size: 0.95rem;">${escapeHtml(sub.planLabel)}</strong>
          <span style="margin-left: 8px; font-size: 0.78rem; padding: 2px 8px; border-radius: 999px; background: rgba(16,185,129,0.16); color: #34d399;">Ativo</span>
        </div>
        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
          ${
            !optedOut
              ? '<button type="button" id="revoke-lgpd-consent-btn" style="padding: 5px 10px; border-radius: 7px; border: 1px solid rgba(245,158,11,0.45); background: rgba(245,158,11,0.12); color: #fbbf24; font-size: 0.78rem; font-weight: 600; cursor: pointer;">Revogar avisos (LGPD)</button>'
              : ''
          }
          <button type="button" id="erase-local-sub-btn" style="padding: 5px 10px; border-radius: 7px; border: 1px solid rgba(239,68,68,0.45); background: rgba(239,68,68,0.12); color: #f87171; font-size: 0.78rem; font-weight: 600; cursor: pointer;">Apagar dados locais</button>
        </div>
      </div>
      <div style="font-size: 0.83rem; color: var(--text-secondary); display: grid; gap: 4px;">
        <div><strong>Início:</strong> ${formatDateBR(sub.startDate)} • <strong>Vencimento:</strong> ${formatDateBR(sub.expirationDate)}</div>
        <div><strong>Alerta de vencimento:</strong> ${escapeHtml(alertStatusText)}</div>
        <div><strong>Canal WhatsApp:</strong> ${phoneDisplay} • <strong>Canal E-mail:</strong> ${emailDisplay}</div>
        <div><strong>Base legal (LGPD):</strong> Consentimento explícito registrado (${escapeHtml((sub.lgpd && sub.lgpd.policyVersion) || LGPD_POLICY_VERSION)}).</div>
      </div>
    `;

    const revokeBtn = document.getElementById('revoke-lgpd-consent-btn');
    if (revokeBtn) {
      revokeBtn.addEventListener('click', revokeLgpdNotificationConsent);
    }
    const eraseBtn = document.getElementById('erase-local-sub-btn');
    if (eraseBtn) {
      eraseBtn.addEventListener('click', clearLocalSubscriptionAndLogs);
    }
  }

  function initSubscriptionPlans() {
    ensureSubscriptionsUI();

    document.querySelectorAll('[data-plan], [data-subscription-plan]').forEach((btn) => {
      if (btn.dataset.planBound === '1') return;
      btn.dataset.planBound = '1';
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const rawKey = btn.dataset.plan || btn.dataset.subscriptionPlan || btn.id || btn.textContent;
        openPlanCheckout(rawKey);
      });
    });

    const checkoutForm = document.getElementById('plan-checkout-modal') || document.getElementById('checkout-form');
    if (checkoutForm && checkoutForm.tagName === 'FORM' && !checkoutForm.dataset.submitBound) {
      checkoutForm.dataset.submitBound = '1';
      checkoutForm.addEventListener('submit', handlePlanCheckoutSubmit);
    }

    renderSubscriptionsSection();
  }

  function renderGoals() {
    const listEl = document.getElementById('goals-list');
    if (!listEl) return;

    const { expense, balance } = computeSummary();
    if (!state.goals.length) {
      listEl.innerHTML =
        '<p style="color: var(--text-secondary); font-size: 0.9rem;">Nenhuma meta cadastrada ainda.</p>';
      return;
    }

    listEl.innerHTML = state.goals
      .map((goal) => {
        const target = Math.max(1, Number(goal.target) || 1);
        const current = /teto|limite|gasto/i.test(goal.title) ? expense : Math.max(0, balance);
        const pct = Math.min(100, Math.max(0, Math.round((current / target) * 100)));
        const currentText = state.hideBalance ? 'R$ ••••' : formatBRL(current);
        const targetText = state.hideBalance ? 'R$ ••••' : formatBRL(target);

        return `
          <div class="card goal-card" data-goal-id="${escapeHtml(goal.id)}" style="margin: 0; padding: 14px 16px;">
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 8px;">
              <strong>${escapeHtml(goal.title)}</strong>
              <span style="font-size: 0.85rem; color: var(--text-secondary);">${pct}%</span>
            </div>
            <div style="font-size: 0.85rem; color: var(--text-secondary); margin-bottom: 8px;">
              ${currentText} de ${targetText}
            </div>
            <div style="width: 100%; height: 8px; background: rgba(255,255,255,0.08); border-radius: 999px; overflow: hidden;">
              <div style="width: ${pct}%; height: 100%; background: #3b82f6;"></div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderAll() {
    renderAuthVisibility();
    toggleHideBalanceVisual();
    renderDashboard();
    renderTransactions();
    renderInstallments();
    renderGoals();
    renderSubscriptionsSection();
  }

  function hasRecentDuplicateTransaction(description, amount, installments, baseDate) {
    const now = Date.now();
    const sig = `${String(description || '').trim().toLowerCase()}|${Number(amount).toFixed(2)}|${installments}|${baseDate}`;
    if (sig === lastReceiptSignature && now - lastReceiptTimestamp < 5000) {
      return true;
    }
    lastReceiptSignature = sig;
    lastReceiptTimestamp = now;
    return false;
  }

  function addTransaction({
    description,
    amount,
    type = 'expense',
    category = 'Outros',
    date = todayISO(),
    totalInstallments = 1,
    isPaid = true,
    skipDuplicateGuard = false
  }) {
    const cleanAmount = sanitizeReceiptAmount(amount) ?? Math.abs(Number(amount) || 0);
    if (!cleanAmount || cleanAmount <= 0) return [];

    const installments = Math.max(1, Math.min(120, parseInt(totalInstallments, 10) || 1));
    const cleanDesc = String(description || 'Lançamento').trim() || 'Lançamento';
    const cleanCat = String(category || 'Outros').trim() || 'Outros';
    const baseDate = String(date || todayISO()).slice(0, 10);

    if (!skipDuplicateGuard && hasRecentDuplicateTransaction(cleanDesc, cleanAmount, installments, baseDate)) {
      return [];
    }

    const normalizedType =
      type === 'income' ? 'income' : type === 'investment' ? 'investment' : 'expense';
    const created = [];
    const stamp = Date.now();

    if (installments > 1) {
      const groupId = `grp_${stamp}_${Math.random().toString(36).slice(2, 7)}`;
      const baseInstallment = Number((cleanAmount / installments).toFixed(2));
      const diffCents = Number((cleanAmount - baseInstallment * installments).toFixed(2));

      for (let i = 1; i <= installments; i++) {
        const instAmount =
          i === installments
            ? Number((baseInstallment + diffCents).toFixed(2))
            : baseInstallment;

        const tx = {
          id: `tx_${stamp}_${i}_${Math.random().toString(36).slice(2, 6)}`,
          installmentGroupId: groupId,
          description: cleanDesc,
          amount: instAmount,
          originalTotalAmount: Number(cleanAmount.toFixed(2)),
          paymentMethod: 'installment',
          type: normalizedType,
          category: cleanCat,
          date: addMonthsISO(baseDate, i - 1),
          installmentNumber: i,
          totalInstallments: installments,
          isPaid: i === 1 ? Boolean(isPaid) : false
        };
        state.transactions.unshift(tx);
        created.push(tx);
      }
    } else {
      const tx = {
        id: `tx_${stamp}_${Math.random().toString(36).slice(2, 7)}`,
        description: cleanDesc,
        amount: Number(cleanAmount.toFixed(2)),
        originalTotalAmount: Number(cleanAmount.toFixed(2)),
        paymentMethod: 'cash',
        type: normalizedType,
        category: cleanCat,
        date: baseDate,
        installmentNumber: 1,
        totalInstallments: 1,
        isPaid: Boolean(isPaid)
      };
      state.transactions.unshift(tx);
      created.push(tx);
    }

    saveState();
    renderAll();
    return created;
  }

  function shrinkImageLeve(file) {
    return new Promise((resolve) => {
      if (!file || !file.type || !file.type.startsWith('image/')) {
        resolve({ blob: file, mimeType: (file && file.type) || 'application/octet-stream' });
        return;
      }

      if (file.size <= 350 * 1024 && typeof createImageBitmap !== 'function') {
        resolve({ blob: file, mimeType: file.type });
        return;
      }

      const url = URL.createObjectURL(file);
      const img = new Image();

      img.onload = () => {
        try {
          const w = img.naturalWidth || img.width || 0;
          const h = img.naturalHeight || img.height || 0;
          if (!w || !h) {
            URL.revokeObjectURL(url);
            resolve({ blob: file, mimeType: file.type });
            return;
          }

          const maxSide = Math.max(w, h);
          const ratio = maxSide > MAX_IMAGE_SIDE ? MAX_IMAGE_SIDE / maxSide : 1;
          const outW = Math.max(1, Math.round(w * ratio));
          const outH = Math.max(1, Math.round(h * ratio));

          const canvas = document.createElement('canvas');
          canvas.width = outW;
          canvas.height = outH;
          const ctx = canvas.getContext('2d', { alpha: false });
          if (!ctx) {
            URL.revokeObjectURL(url);
            resolve({ blob: file, mimeType: file.type });
            return;
          }

          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, outW, outH);
          ctx.drawImage(img, 0, 0, outW, outH);

          canvas.toBlob(
            (blob) => {
              URL.revokeObjectURL(url);
              canvas.width = 0;
              canvas.height = 0;
              if (blob && blob.size > 0) {
                resolve({ blob, mimeType: 'image/jpeg' });
              } else {
                resolve({ blob: file, mimeType: file.type });
              }
            },
            'image/jpeg',
            JPEG_QUALITY
          );
        } catch (_) {
          URL.revokeObjectURL(url);
          resolve({ blob: file, mimeType: file.type });
        }
      };

      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve({ blob: file, mimeType: file.type });
      };

      img.src = url;
    });
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        const base64 = result.includes(',') ? result.split(',')[1] : result;
        resolve(base64);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  function detectInstallmentsFromText(text) {
    const raw = String(text || '');
    if (!raw.trim()) return 1;
    const patterns = [
      /\b(\d{1,2})\s*[x×]\b/i,
      /\(\s*(\d{1,2})\s*[x×]\s*R?\$?/i,
      /\b(?:em|de|parcelado\s+em|parcelas\s+em|até)\s+(\d{1,2})\s*(?:x|vezes|parcelas?)\b/i,
      /\b(\d{1,2})\s*(?:vezes|parcelas?)\b/i,
      /\b0?([2-9]|1[0-2])\s*\/\s*(0?[2-9]|1[0-2])\b/
    ];
    for (const re of patterns) {
      const m = raw.match(re);
      if (m) {
        const candidate = parseInt(m[1], 10);
        if (candidate >= 2 && candidate <= 72) {
          return candidate;
        }
      }
    }
    return 1;
  }

  function stripDatesHoursAndIdsFromText(text) {
    return String(text || '')
      .replace(/\b\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}\b/g, ' ')
      .replace(/\b\d{2,4}[\/\-.]\d{1,2}[\/\-.]\d{1,2}\b/g, ' ')
      .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, ' ')
      .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, ' ')
      .replace(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, ' ')
      .replace(/\b(?:operação|operacao|aut|nsu|aid|série|serie|protocolo|chave(?:\s+de\s+acesso)?|nfc-?e|nf-?e)\s*#?\s*[:\-]?\s*[a-z0-9\s.-]{6,}/gi, ' ')
      .replace(/(?:\d[\s.-]*){8,}/g, ' ')
      .replace(/(?:^|[^\d,])(?:19|20)[.\s]?\d{2}(?=$|[^\d,])/g, ' ');
  }

  function extractPaidValueFromReceiptText(text) {
    if (!text || typeof text !== 'string') return null;

    const linhas = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const termosIgnorar = [
      'CHAVE DE ACESSO',
      'PROTOCOLO',
      'CNPJ',
      'CPF',
      'LEI FEDERAL',
      'TRIBUTOS',
      'NSU',
      'NFC-E',
      'NF-E',
      'SERIE',
      'SÉRIE',
      'OPERADORA',
      'CAIXA',
      'CONSULTA',
      'HTTP',
      'WWW.',
      'DATA DE AUTORIZA',
      'CONSUMIDOR',
      'EMISSÃO',
      'EMISSAO',
      'VENCIMENTO'
    ];

    const termosPrioritarios = [
      'VALOR PAGO',
      'VALOR TOTAL',
      'TOTAL A PAGAR',
      'TOTAL GERAL',
      'TOTAL',
      'VALOR DA COMPRA',
      'VALOR DO PIX',
      'PIX'
    ];

    const temTermoIgnorado = (linha) => {
      const upper = linha.toUpperCase();
      return termosIgnorar.some((termo) => upper.includes(termo));
    };

    const extrairValoresDaLinha = (linha) => {
      if (!linha || temTermoIgnorado(linha)) return [];

      const limpa = stripDatesHoursAndIdsFromText(linha);
      const regex =
        /R\$\s*(\d{1,3}(?:[.\s]\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?)|(\d{1,3}(?:[.\s]\d{3})+,\d{1,2}|\d+,\d{1,2})\b/gi;

      const encontrados = [];
      for (const m of limpa.matchAll(regex)) {
        const bruto = (m[1] || m[2] || '').replace(/\s+/g, '');
        const parsed = parseCurrencyInput(bruto);
        const val = sanitizeReceiptAmount(parsed);
        if (val !== null) {
          encontrados.push({
            val,
            hasRS: /R\$/i.test(m[0]),
            hasComma: bruto.includes(',')
          });
        }
      }
      return encontrados;
    };

    for (let i = 0; i < linhas.length; i++) {
      const linha = linhas[i];
      const upper = linha.toUpperCase();
      if (temTermoIgnorado(linha)) continue;

      const batePrioridade = termosPrioritarios.some((t) => upper.includes(t));
      if (batePrioridade) {
        const naMesma = extrairValoresDaLinha(linha);
        if (naMesma.length > 0) {
          naMesma.sort((a, b) => {
            if (a.hasRS !== b.hasRS) return b.hasRS - a.hasRS;
            if (a.hasComma !== b.hasComma) return b.hasComma - a.hasComma;
            return b.val - a.val;
          });
          return naMesma[0].val;
        }

        if (i + 1 < linhas.length) {
          const naProxima = extrairValoresDaLinha(linhas[i + 1]);
          if (naProxima.length > 0) {
            naProxima.sort((a, b) => {
              if (a.hasRS !== b.hasRS) return b.hasRS - a.hasRS;
              if (a.hasComma !== b.hasComma) return b.hasComma - a.hasComma;
              return b.val - a.val;
            });
            return naProxima[0].val;
          }
        }
      }
    }

    return null;
  }

  function extractMoneyTokensFromText(text) {
    const paidStrict = extractPaidValueFromReceiptText(text);
    if (paidStrict !== null) {
      return [
        {
          val: paidStrict,
          hasRS: true,
          raw: `R$ ${paidStrict.toFixed(2).replace('.', ',')}`
        }
      ];
    }

    const cleaned = stripDatesHoursAndIdsFromText(text);
    const regex =
      /R\$\s*(\d{1,3}(?:[.\s]\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?)|(\d{1,3}(?:[.\s]\d{3})+,\d{1,2}|\d+,\d{1,2})\b/gi;
    const items = [];
    for (const m of cleaned.matchAll(regex)) {
      const hasRS = /R\$/i.test(m[0]);
      const rawNum = (m[1] || m[2] || '').replace(/\s+/g, '');
      const val = sanitizeReceiptAmount(parseCurrencyInput(rawNum));
      if (val !== null && val < 5000000) {
        items.push({ val, hasRS, raw: m[0].trim() });
      }
    }
    return items;
  }

  function pickBestAmountFromOCRText(text, installments) {
    const paidStrict = extractPaidValueFromReceiptText(text);
    if (paidStrict !== null) {
      return paidStrict;
    }

    const lines = String(text || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const ignoreLineRegex =
      /\b(chave\s*(?:de\s*)?acesso|protocolo|cnpj|cpf|lei\s*federal|tributos|nsu|nfc-?e|nf-?e|s[ée]rie|operadora|caixa|consulta|http|www\.|data\s*de\s*autoriza|emiss[aã]o|vencimento)\b/i;
    const totalKeywords =
      /\b(total|você\s*cobrou|voce\s*cobrou|valor\s*(?:da\s*)?(?:compra|pago|final|liquido|líquido)|a\s*pagar|aprovado|pix)\b/i;
    const installmentLineRegex = /\(\s*\d{1,2}\s*[x×]|\b\d{1,2}\s*[x×]\s*R?\$|\bparcela/i;

    const priorityAmounts = [];
    const fallbackAmounts = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (ignoreLineRegex.test(line)) continue;

      const nextLine = lines[i + 1] || '';
      const isInstallmentLine = installmentLineRegex.test(line);

      let tokens = extractMoneyTokensFromText(line);
      if (
        !tokens.length &&
        totalKeywords.test(line) &&
        nextLine &&
        !ignoreLineRegex.test(nextLine) &&
        !installmentLineRegex.test(nextLine)
      ) {
        tokens = extractMoneyTokensFromText(nextLine);
      }

      if (!tokens.length) continue;

      for (const tk of tokens) {
        const cleanVal = sanitizeReceiptAmount(tk.val);
        if (cleanVal === null) continue;

        if (totalKeywords.test(line) && !isInstallmentLine) {
          priorityAmounts.push(cleanVal);
        } else if (!isInstallmentLine) {
          fallbackAmounts.push(cleanVal);
        }
      }
    }

    if (priorityAmounts.length) {
      return Math.max(...priorityAmounts);
    }

    if (fallbackAmounts.length) {
      return Math.max(...fallbackAmounts);
    }

    if (installments > 1) {
      for (const line of lines) {
        if (ignoreLineRegex.test(line)) continue;
        if (installmentLineRegex.test(line)) {
          const instTokens = extractMoneyTokensFromText(line)
            .map((t) => sanitizeReceiptAmount(t.val))
            .filter((v) => v !== null);
          if (instTokens.length) {
            const multiplied = sanitizeReceiptAmount(Math.max(...instTokens) * installments);
            if (multiplied !== null) return multiplied;
          }
        }
      }
    }

    return 0;
  }

  async function extractReceiptWithOCR(sourceBlob) {
    if (typeof Tesseract === 'undefined') {
      return {
        amount: 0,
        installments: 1,
        paymentMethod: 'cash',
        description: 'Compra via Comprovante',
        source: 'none'
      };
    }

    const { data } = await Tesseract.recognize(sourceBlob, 'por');
    const text = (data && data.text) || '';
    const installments = detectInstallmentsFromText(text);
    const amount = pickBestAmountFromOCRText(text, installments);

    let description = 'Compra via Comprovante';
    if (/mercado\s*pago/i.test(text)) {
      description = 'Mercado Pago';
    }

    return {
      amount,
      installments,
      paymentMethod: installments > 1 ? 'installment' : 'cash',
      description,
      source: 'ocr'
    };
  }

  async function extractReceiptWithAI(file) {
    const { blob: lightBlob, mimeType } = await shrinkImageLeve(file);
    const apiKey = getGeminiApiKey();

    if (!apiKey) {
      return await extractReceiptWithOCR(lightBlob);
    }

    try {
      const base64Data = await blobToBase64(lightBlob);
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 20000);

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    inline_data: {
                      mime_type: mimeType,
                      data: base64Data
                    }
                  },
                  {
                    text:
                      'Extraia os dados financeiros deste comprovante ou nota/requisição.\n' +
                      'Regras:\n' +
                      '- "amount": valor monetário final/total da operação como número (ex.: 4378.00 ou 9.85). Nunca use datas, horários, anos de calendário, CPF, CNPJ, chave de acesso, protocolo ou NSU.\n' +
                      '- "installments": quantidade de parcelas (1 se à vista).\n' +
                      '- "description": nome curto do estabelecimento, emissor ou meio de pagamento.\n' +
                      'Responda apenas em JSON válido.'
                  }
                ]
              }
            ],
            generationConfig: {
              temperature: 0,
              responseMimeType: 'application/json',
              responseSchema: {
                type: 'OBJECT',
                properties: {
                  amount: { type: 'NUMBER' },
                  installments: { type: 'INTEGER' },
                  description: { type: 'STRING' }
                },
                required: ['amount', 'installments']
              }
            }
          })
        }
      );

      clearTimeout(timeoutId);

      if (!response.ok) {
        throw new Error(`Falha na API Gemini (${response.status})`);
      }

      const data = await response.json();
      const rawText =
        data &&
        data.candidates &&
        data.candidates[0] &&
        data.candidates[0].content &&
        data.candidates[0].content.parts &&
        data.candidates[0].content.parts[0] &&
        data.candidates[0].content.parts[0].text;

      const parsed = JSON.parse(rawText || '{}');
      const rawAmount =
        typeof parsed.amount === 'string' ? parseCurrencyInput(parsed.amount) : Number(parsed.amount);
      const amount = sanitizeReceiptAmount(rawAmount) ?? 0;
      const installments = Math.max(1, Math.min(120, parseInt(parsed.installments, 10) || 1));
      const description = String(parsed.description || '').trim() || 'Compra via Comprovante';

      if (amount <= 0) {
        return await extractReceiptWithOCR(lightBlob);
      }

      return {
        amount,
        installments,
        paymentMethod: installments > 1 ? 'installment' : 'cash',
        description,
        source: 'ai'
      };
    } catch (aiErr) {
      console.warn('Falha ou demora na IA, usando fallback OCR:', aiErr);
      return await extractReceiptWithOCR(lightBlob);
    }
  }

  function populateTransactionFormFromReceipt(parsed) {
    const descInput = document.getElementById('description');
    const amountInput = document.getElementById('amount');
    const dateInput = document.getElementById('date');
    const typeSelect = document.getElementById('type');
    const installmentsInput = document.getElementById('installments');

    const safeAmount = sanitizeReceiptAmount(parsed && parsed.amount);

    if (descInput && parsed.description) {
      descInput.value = parsed.description;
    }
    if (amountInput && safeAmount !== null && safeAmount > 0) {
      amountInput.value = safeAmount.toFixed(2);
    }
    if (dateInput && !dateInput.value) {
      dateInput.value = todayISO();
    }
    if (typeSelect) {
      typeSelect.value = 'expense';
    }
    if (installmentsInput) {
      installmentsInput.value = String(parsed.installments || 1);
    }
  }

  async function handleReceiptFile(file) {
    if (!file || isProcessingReceipt) return;
    isProcessingReceipt = true;
    notifyUser('Lendo comprovante...', 0);

    try {
      const parsed = await extractReceiptWithAI(file);
      const safeAmount = sanitizeReceiptAmount(parsed && parsed.amount);

      if (safeAmount === null || safeAmount <= 0) {
        notifyUser('Não foi possível ler o valor. Preencha manualmente.', 4000);
        return;
      }

      populateTransactionFormFromReceipt({ ...parsed, amount: safeAmount });

      const catEl = document.getElementById('category');
      const dateEl = document.getElementById('date');
      const typeEl = document.getElementById('type');
      const descEl = document.getElementById('description');
      const instEl = document.getElementById('installments');

      const finalDescription =
        (descEl && descEl.value && descEl.value.trim()) ||
        parsed.description ||
        'Compra via Comprovante';
      const finalCategory = (catEl && catEl.value) || 'Outros';
      const finalDate = (dateEl && dateEl.value) || todayISO();
      const finalType = (typeEl && typeEl.value) || 'expense';
      const finalInstallments = Math.max(
        1,
        parseInt((instEl && instEl.value) || parsed.installments || 1, 10) || 1
      );

      const created = addTransaction({
        description: finalDescription,
        amount: safeAmount,
        type: finalType,
        category: finalCategory,
        date: finalDate,
        totalInstallments: finalInstallments,
        isPaid: true
      });

      if (!created.length) {
        notifyUser('Lançamento já registrado.', 2500);
        return;
      }

      notifyUser('Lançamento adicionado!', 2500);
    } catch (err) {
      console.error('Erro ao processar comprovante:', err);
      notifyUser('Erro ao ler o comprovante.', 3500);
    } finally {
      isProcessingReceipt = false;
    }
  }

  function initReceiptScanner() {
    const fileInput =
      document.getElementById('receipt-file-input') ||
      document.getElementById('scan-receipt-input') ||
      document.querySelector('input[type="file"]');

    const scanBtn =
      document.getElementById('scan-receipt-btn') ||
      document.getElementById('btn-scan-receipt') ||
      document.querySelector('[data-action="scan-receipt"]');

    if (scanBtn && fileInput) {
      scanBtn.addEventListener('click', () => {
        if (isProcessingReceipt) return;
        fileInput.click();
      });
    }

    if (fileInput) {
      fileInput.addEventListener('change', async (e) => {
        const inputEl = e.target;
        const file = inputEl && inputEl.files && inputEl.files[0];
        if (!file) return;
        await handleReceiptFile(file);
        inputEl.value = '';
      });
    }
  }

  function initPrintExport() {
    const triggerPrint = (e) => {
      if (e) e.preventDefault();
      try {
        window.print();
      } catch (err) {
        console.error('Erro ao abrir impressão:', err);
        notifyUser('Não foi possível abrir a impressão neste navegador.', 3000);
      }
    };

    const explicitButtons = document.querySelectorAll(
      '#print-btn, #export-pdf-btn, #export-print-btn, #btn-print, #btn-export-pdf, [data-action="print"], [data-action="export-pdf"]'
    );
    explicitButtons.forEach((btn) => {
      btn.addEventListener('click', triggerPrint);
    });

    document.querySelectorAll('button, a').forEach((el) => {
      const txt = (el.textContent || '').trim().toLowerCase();
      if (txt.includes('imprimir') || txt.includes('exportar pdf') || txt.includes('pdf')) {
        if (!el.dataset.printBound) {
          el.dataset.printBound = '1';
          el.addEventListener('click', triggerPrint);
        }
      }
    });
  }

  function initNavigationAndActions() {
    document.querySelectorAll('.nav-item[data-section]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        showSection(btn.dataset.section);
      });
    });

    const hideBtn = getHideBalanceButton();
    if (hideBtn) {
      hideBtn.addEventListener('click', (e) => {
        e.preventDefault();
        state.hideBalance = !state.hideBalance;
        saveState();
        renderAll();
      });
    }

    const txForm =
      document.getElementById('transaction-form') ||
      document.getElementById('add-transaction-form');
    if (txForm) {
      txForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const descEl = document.getElementById('description');
        const amtEl = document.getElementById('amount');
        const typeEl = document.getElementById('type');
        const catEl = document.getElementById('category');
        const dateEl = document.getElementById('date');
        const instEl = document.getElementById('installments');

        const amount = sanitizeReceiptAmount(parseCurrencyInput(amtEl ? amtEl.value : 0));
        if (!amount || amount <= 0) {
          notifyUser('Informe um valor válido maior que zero.', 3000);
          return;
        }

        const totalInstallments = instEl ? Math.max(1, parseInt(instEl.value, 10) || 1) : 1;

        addTransaction({
          description: descEl ? descEl.value : 'Lançamento',
          amount,
          type: typeEl ? typeEl.value : 'expense',
          category: catEl ? catEl.value : 'Outros',
          date: dateEl && dateEl.value ? dateEl.value : todayISO(),
          totalInstallments
        });

        txForm.reset();
        if (dateEl) dateEl.value = todayISO();
        notifyUser('Lançamento salvo!', 2500);
      });
    }

    const startFilter = document.getElementById('filter-start-date');
    const endFilter = document.getElementById('filter-end-date');
    if (startFilter) {
      startFilter.addEventListener('change', () => {
        state.filterStartDate = startFilter.value || '';
        saveState();
        renderTransactions();
      });
    }
    if (endFilter) {
      endFilter.addEventListener('change', () => {
        state.filterEndDate = endFilter.value || '';
        saveState();
        renderTransactions();
      });
    }

    initPrintExport();
    window.setGeminiKey = setGeminiApiKey;
  }

  document.addEventListener('DOMContentLoaded', () => {
    loadState();
    const dateInput = document.getElementById('date');
    if (dateInput && !dateInput.value) {
      dateInput.value = todayISO();
    }
    initNavigationAndActions();
    initSubscriptionPlans();
    initReceiptScanner();
    resetVoicePrompt();
    showSection(state.activeSection || 'dashboard-section');
    renderAll();
  });
})();