(() => {
  'use strict';

  const STORAGE_KEY = 'meu_financeiro_state_v1';
  const USERS_KEY = 'meu_financeiro_users_v1';
  const SESSION_KEY = 'meu_financeiro_session_v1';
  const SUBSCRIPTION_ENDPOINT = '/api/subscriptions/checkout';
  const LGPD_OPT_OUT_ENDPOINT = '/api/lgpd/opt-out';
  const LGPD_POLICY_VERSION = '1.0';
  const MAX_IMAGE_SIDE = 1280;
  const JPEG_QUALITY = 0.82;

  const PLAN_RULES = {
    trial_7d: {
      id: 'trial_7d',
      label: 'Teste Grátis (7 Dias)',
      durationDays: 7,
      alertOnDay: 6,
      summary: '7 dias grátis com aviso no 6º dia.'
    },
    monthly: {
      id: 'monthly',
      label: 'Plano Mensal',
      durationDays: 30,
      alertOnDay: 27,
      summary: 'Cobrança mensal com aviso prévio.'
    },
    annual: {
      id: 'annual',
      label: 'Plano Anual',
      durationDays: 365,
      alertOnDay: 358,
      summary: 'Cobrança anual com aviso prévio.'
    }
  };

  let activeRecognition = null;
  let voiceTranscriptBuffer = '';
  let lastReceiptSignature = '';
  let lastReceiptTimestamp = 0;
  let pendingCheckoutPlanKey = null;

  const defaultState = () => ({
    transactions: [],
    goals: [],
    monthlyLimit: 0,
    hideBalance: false,
    filterStartDate: '',
    filterEndDate: '',
    subscription: null,
    lgpdConsentLog: [],
    isRecording: false
  });

  let state = loadState();

  function todayISO() {
    return new Date().toISOString().slice(0, 10);
  }

  function addDaysISO(isoDate, days) {
    const base = new Date(`${String(isoDate || todayISO()).slice(0, 10)}T12:00:00`);
    base.setDate(base.getDate() + (Number(days) || 0));
    return base.toISOString().slice(0, 10);
  }

  function addMonthsISO(isoDate, months) {
    const base = new Date(`${String(isoDate || todayISO()).slice(0, 10)}T12:00:00`);
    const day = base.getDate();
    base.setMonth(base.getMonth() + (Number(months) || 0));
    if (base.getDate() < day) base.setDate(0);
    return base.toISOString().slice(0, 10);
  }

  function formatBRL(value) {
    return (Number(value) || 0).toLocaleString('pt-BR', {
      style: 'currency',
      currency: 'BRL'
    });
  }

  function formatDateBR(isoDate) {
    const s = String(isoDate || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s || '-';
    const [y, m, d] = s.split('-');
    return `${d}/${m}/${y}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizePhoneBR(raw) {
    return String(raw || '').replace(/\D/g, '');
  }

  function isValidPhoneBR(raw) {
    const digits = normalizePhoneBR(raw);
    return digits.length >= 10 && digits.length <= 13;
  }

  function isValidEmail(raw) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(raw || '').trim());
  }

  function maskEmailForUI(email) {
    const s = String(email || '').trim();
    const [user, domain] = s.split('@');
    if (!user || !domain) return '***';
    return `${user.slice(0, 2)}***@${domain}`;
  }

  function maskPhoneForUI(phone) {
    const d = normalizePhoneBR(phone);
    if (d.length < 4) return '***';
    return `••••${d.slice(-4)}`;
  }

  function parseCurrencyInput(raw) {
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
    const cleaned = String(raw || '')
      .replace(/R\$/gi, '')
      .replace(/\s+/g, '')
      .replace(/\.(?=\d{3}(?:,|$))/g, '')
      .replace(',', '.');
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : null;
  }

  function sanitizeReceiptAmount(val) {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0 || n > 10000000) return null;
    return Number(n.toFixed(2));
  }

  function getSessionUser() {
    try {
      return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    } catch (_) {
      return null;
    }
  }

  function setSessionUser(user) {
    if (!user) localStorage.removeItem(SESSION_KEY);
    else localStorage.setItem(SESSION_KEY, JSON.stringify(user));
  }

  function getUserStorageKey() {
    const session = getSessionUser();
    const email = session && session.email ? String(session.email).toLowerCase() : 'guest';
    return `${STORAGE_KEY}:${email}`;
  }

  function loadState() {
    try {
      const session = getSessionUser();
      const key = session && session.email ? `${STORAGE_KEY}:${session.email.toLowerCase()}` : STORAGE_KEY;
      const raw = localStorage.getItem(key) || localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      return { ...defaultState(), ...JSON.parse(raw) };
    } catch (_) {
      return defaultState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(getUserStorageKey(), JSON.stringify(state));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.warn('Falha ao salvar estado local:', err);
    }
  }

  function notifyUser(message, duration = 3000) {
    let toast = document.getElementById('mf-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'mf-toast';
      toast.style.cssText =
        'position:fixed;right:18px;bottom:18px;z-index:9999;max-width:360px;padding:11px 15px;border-radius:10px;background:#0f172a;color:#f8fafc;border:1px solid rgba(148,163,184,0.35);box-shadow:0 10px 25px rgba(0,0,0,0.45);font-size:0.86rem;font-weight:600;display:none;';
      document.body.appendChild(toast);
    }
    toast.textContent = String(message || '');
    toast.style.display = 'block';

    const statusEl = document.getElementById('voice-status');
    if (statusEl && /ouvindo|microfone|voz|áudio|audio|falha|permissão/i.test(message)) {
      statusEl.textContent = String(message);
    }

    clearTimeout(notifyUser._timer);
    if (duration > 0) {
      notifyUser._timer = setTimeout(() => {
        toast.style.display = 'none';
      }, duration);
    }
  }

  function getVoiceButton() {
    return (
      document.getElementById('start-record-btn') ||
      document.querySelector('[data-role="voice-btn"], .voice-inline-trigger')
    );
  }

  function resetVoicePrompt() {
    const statusEl = document.getElementById('voice-status');
    if (statusEl) statusEl.textContent = 'Microfone pronto.';
  }

  function computeSummary() {
    let income = 0;
    let expense = 0;
    let investment = 0;

    for (const tx of state.transactions || []) {
      const amt = Number(tx.amount) || 0;
      if (tx.type === 'income') income += amt;
      else if (tx.type === 'investment') investment += amt;
      else expense += amt;
    }

    const balance = income - expense - investment;
    return { income, expense, investment, balance, referenceIncome: income };
  }

  function renderAuthVisibility() {
    const authScreen = document.getElementById('auth-screen');
    const appScreen = document.getElementById('app-screen');
    const user = getSessionUser();

    if (authScreen && appScreen) {
      if (user) {
        authScreen.style.display = 'none';
        appScreen.style.display = 'flex';
      } else {
        authScreen.style.display = 'none';
        appScreen.style.display = 'flex';
      }
    }
  }

  function toggleHideBalanceVisual() {
    const btn = document.getElementById('toggle-balance-btn');
    if (btn) btn.setAttribute('aria-pressed', state.hideBalance ? 'true' : 'false');
  }

  function ensureEditableMonthlyLimitControl() {
    const alertCard = document.getElementById('monthly-budget-alert');
    if (!alertCard || document.getElementById('monthly-limit-inline-wrap')) return;

    const wrap = document.createElement('div');
    wrap.id = 'monthly-limit-inline-wrap';
    wrap.className = 'no-print';
    wrap.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px;';
    wrap.innerHTML = `
      <input id="monthly-limit-input" type="number" step="0.01" min="0" placeholder="Receita/limite mensal (R$)"
        value="${state.monthlyLimit ? Number(state.monthlyLimit) : ''}"
        style="max-width:240px;padding:7px 10px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:rgba(2,6,23,0.55);color:#f8fafc;font-size:0.85rem;" />
      <button type="button" id="save-monthly-limit-btn" class="btn-secondary" style="padding:7px 14px;font-size:0.84rem;">Salvar limite</button>
    `;
    alertCard.appendChild(wrap);

    document.getElementById('save-monthly-limit-btn').addEventListener('click', () => {
      const val = Number(document.getElementById('monthly-limit-input').value) || 0;
      state.monthlyLimit = Math.max(0, val);
      saveState();
      renderDashboard();
      notifyUser('Receita mensal atualizada.', 2500);
    });
  }

  function normalizeGoal(goal) {
    return {
      id: goal.id || `goal_${Date.now()}`,
      name: goal.name || goal.title || 'Meta',
      targetAmount: Number(goal.targetAmount ?? goal.target ?? 0) || 0,
      savedAmount: Number(goal.savedAmount || 0) || 0,
      linkMode: goal.linkMode || 'manual'
    };
  }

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
      running += tx.type === 'income' ? amt : -amt;
      const d = String(tx.date || '').slice(5, 10);
      const label = d ? `${d.slice(3, 5)}/${d.slice(0, 2)}` : '';
      points.push({ label, value: Number(running.toFixed(2)) });
    }
    if (points.length === 1) points.push({ label: 'Hoje', value: 0 });

    const width = 680;
    const height = 195;
    const padX = 36;
    const padTop = 22;
    const padBottom = 30;
    const innerW = width - padX * 2;
    const innerH = height - padTop - padBottom;

    const values = points.map((p) => p.value);
    const minVal = Math.min(...values, 0);
    let maxVal = Math.max(...values, 0);
    if (minVal === maxVal) maxVal = minVal + 100;
    const range = maxVal - minVal;

    const coords = points.map((p, idx) => ({
      x: Number((padX + (idx / Math.max(1, points.length - 1)) * innerW).toFixed(1)),
      y: Number((padTop + (1 - (p.value - minVal) / range) * innerH).toFixed(1)),
      ...p
    }));

    const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');
    const baselineY = padTop + innerH;
    const areaPath = `${linePath} L ${coords[coords.length - 1].x} ${baselineY} L ${coords[0].x} ${baselineY} Z`;
    const lastPt = coords[coords.length - 1];

    const maxLabel = state.hideBalance ? 'R$ ••••' : formatBRL(maxVal);
    const minLabel = state.hideBalance ? 'R$ ••••' : formatBRL(minVal);
    const lastLabel = state.hideBalance ? 'R$ ••••' : formatBRL(lastPt.value);

    const step = Math.max(1, Math.ceil(coords.length / 6));
    const xLabelsSvg = coords
      .filter((_, idx) => idx === 0 || idx === coords.length - 1 || idx % step === 0)
      .map((c) => `<text x="${c.x}" y="${height - 8}" text-anchor="middle" fill="#94a3b8" font-size="11">${escapeHtml(c.label)}</text>`)
      .join('');

    const dotsSvg = coords
      .map((c) => `<circle cx="${c.x}" cy="${c.y}" r="${c === lastPt ? 5 : 3.2}" fill="#93c5fd" stroke="#0f172a" stroke-width="1.6" />`)
      .join('');

    container.innerHTML = `
      <svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" preserveAspectRatio="none" style="display:block;overflow:visible;">
        <defs>
          <linearGradient id="blueAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#3b82f6" stop-opacity="0.72" />
            <stop offset="100%" stop-color="#0f172a" stop-opacity="0.02" />
          </linearGradient>
          <linearGradient id="blueLineGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#38bdf8" />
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
    const { income, expense, investment, balance, referenceIncome } = computeSummary();
    const mask = (v) => (state.hideBalance ? 'R$ ••••' : formatBRL(v));

    const setTxt = (id, txt) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };

    setTxt('balance-value', mask(balance));
    setTxt('income-value', mask(income));
    setTxt('expense-value', mask(expense));
    setTxt('investment-value', mask(investment));

    const ref = Number(state.monthlyLimit) > 0 ? Number(state.monthlyLimit) : 0;
    const pct = ref > 0 ? Math.min(100, Math.max(0, Math.round((expense / ref) * 100))) : 0;

    const bar = document.getElementById('monthly-consumption-bar');
    if (bar) bar.style.width = `${pct}%`;
    setTxt(
      'monthly-consumption-label',
      state.hideBalance ? '••% da receita' : ref > 0 ? `${pct}% de ${formatBRL(ref)}` : 'Defina sua receita mensal'
    );
    setTxt(
      'monthly-alert-message',
      state.hideBalance
        ? 'Valores ocultos no modo privacidade.'
        : ref <= 0
          ? 'Informe abaixo a sua receita mensal para acompanhar o consumo.'
          : expense > ref
            ? `Atenção: consumo acima da sua receita (${formatBRL(ref)}).`
            : `Receita de referência: ${formatBRL(ref)} (entradas: ${formatBRL(referenceIncome)}).`
    );

    ensureEditableMonthlyLimitControl();
    renderBalanceEvolutionChart();
  }

  function getFilteredTransactions() {
    return (state.transactions || []).filter((tx) => {
      const d = String(tx.date || '').slice(0, 10);
      if (state.filterStartDate && d < state.filterStartDate) return false;
      if (state.filterEndDate && d > state.filterEndDate) return false;
      return true;
    });
  }

  function renderTransactions() {
    const tbody = document.getElementById('transactions-tbody');
    if (!tbody) return;

    const filtered = getFilteredTransactions();
    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="6" style="color:var(--text-secondary);padding:14px;">Nenhum lançamento encontrado no período.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered
      .map((tx) => {
        const isIncome = tx.type === 'income';
        const isInv = tx.type === 'investment';
        const sign = isIncome ? '+' : '-';
        const color = isIncome ? '#10b981' : isInv ? '#3b82f6' : '#ef4444';
        const typeLabel = isIncome ? 'Entrada' : isInv ? 'Investimento' : 'Saída';
        const badge =
          tx.totalInstallments > 1
            ? ` <span style="font-size:0.78rem;color:var(--text-secondary);">(${tx.installmentNumber || 1}/${tx.totalInstallments}x)</span>`
            : '';
        const amountText = state.hideBalance ? `${sign} R$ ••••` : `${sign} ${formatBRL(tx.amount)}`;

        return `
          <tr data-id="${escapeHtml(tx.id)}">
            <td>${formatDateBR(tx.date)}</td>
            <td>${escapeHtml(tx.description)}${badge}</td>
            <td>${escapeHtml(tx.category || 'Outros')}</td>
            <td>${typeLabel}</td>
            <td style="color:${color};font-weight:700;white-space:nowrap;">${amountText}</td>
            <td class="no-print">
              <button type="button" class="delete-tx-btn" data-delete-id="${escapeHtml(tx.id)}" style="background:transparent;border:1px solid rgba(148,163,184,0.3);color:#f87171;padding:4px 9px;border-radius:6px;cursor:pointer;">Excluir</button>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('.delete-tx-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.dataset.deleteId;
        state.transactions = state.transactions.filter((item) => item.id !== id);
        saveState();
        renderAll();
      });
    });
  }

  function renderInstallments() {
    const listEl = document.getElementById('installments-list');
    if (!listEl) return;

    const items = (state.transactions || [])
      .filter((tx) => Number(tx.totalInstallments) > 1)
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

    if (!items.length) {
      listEl.innerHTML = '<p style="color:var(--text-secondary);font-size:0.9rem;margin:0;">Nenhuma compra parcelada cadastrada.</p>';
      return;
    }

    listEl.innerHTML = items
      .map((tx) => {
        const paid = Boolean(tx.isPaid);
        const amt = state.hideBalance ? 'R$ ••••' : formatBRL(tx.amount);
        return `
          <div class="card" style="margin:0;padding:14px;">
            <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:6px;">
              <strong>${escapeHtml(tx.description)}</strong>
              <span style="color:${paid ? '#34d399' : '#fbbf24'};font-size:0.82rem;">${paid ? 'Paga' : 'Pendente'}</span>
            </div>
            <div style="font-size:0.85rem;color:var(--text-secondary);margin-bottom:10px;">
              Parcela ${tx.installmentNumber || 1}/${tx.totalInstallments} • Venc.: ${formatDateBR(tx.date)} • <strong>${amt}</strong>
            </div>
            <button type="button" class="toggle-installment-btn btn-secondary" data-tx-id="${escapeHtml(tx.id)}">
              ${paid ? 'Desfazer' : 'Pagar 1 Parcela'}
            </button>
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('.toggle-installment-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tx = state.transactions.find((t) => t.id === btn.dataset.txId);
        if (tx) {
          tx.isPaid = !tx.isPaid;
          saveState();
          renderInstallments();
        }
      });
    });
  }

  function renderGoals() {
    const listEl = document.getElementById('goals-list');
    if (!listEl) return;

    const { balance, referenceIncome } = computeSummary();
    if (!Array.isArray(state.goals) || !state.goals.length) {
      listEl.innerHTML = '<p style="color:var(--text-secondary);font-size:0.9rem;">Nenhuma meta cadastrada ainda.</p>';
      return;
    }

    listEl.innerHTML = state.goals
      .map((raw) => {
        const g = normalizeGoal(raw);
        const target = Math.max(1, g.targetAmount);
        const current = g.linkMode === 'balance' ? Math.max(0, balance) : g.linkMode === 'income' ? Math.max(0, referenceIncome) : g.savedAmount;
        const pct = Math.min(100, Math.max(0, Math.round((current / target) * 100)));
        return `
          <div class="card goal-card" style="margin:0;padding:14px 16px;">
            <div style="display:flex;justify-content:space-between;margin-bottom:8px;">
              <strong>${escapeHtml(g.name)}</strong>
              <span style="font-size:0.85rem;color:var(--text-secondary);">${pct}%</span>
            </div>
            <div style="font-size:0.85rem;color:var(--text-secondary);margin-bottom:8px;">
              ${state.hideBalance ? 'R$ ••••' : formatBRL(current)} de ${state.hideBalance ? 'R$ ••••' : formatBRL(target)}
            </div>
            <div style="width:100%;height:8px;background:rgba(255,255,255,0.08);border-radius:999px;overflow:hidden;">
              <div style="width:${pct}%;height:100%;background:#3b82f6;"></div>
            </div>
          </div>
        `;
      })
      .join('');
  }function resolvePlanKey(rawKey) {
    const k = String(rawKey || '').trim().toLowerCase();
    if (!k) return 'monthly';
    if (PLAN_RULES[k]) return k;
    if (k.includes('trial') || k.includes('teste') || k.includes('7')) return 'trial_7d';
    if (k.includes('month') || k.includes('mensal')) return 'monthly';
    if (k.includes('year') || k.includes('annual') || k.includes('anual')) return 'annual';
    return 'monthly';
  }

  function getSelectedHtmlPlanKey() {
    const checked = document.querySelector('input[name="plan"]:checked');
    return resolvePlanKey(checked ? checked.value : pendingCheckoutPlanKey || 'trial_7d');
  }

  function recordLgpdConsent({ action, channel, email, phone, planId, notes }) {
    if (!Array.isArray(state.lgpdConsentLog)) state.lgpdConsentLog = [];
    state.lgpdConsentLog.unshift({
      id: `lgpd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: action || 'consent_granted',
      policyVersion: LGPD_POLICY_VERSION,
      planId: planId || null,
      channel: channel || 'whatsapp_email',
      maskedEmail: email ? maskEmailForUI(email) : null,
      maskedPhone: phone ? maskPhoneForUI(phone) : null,
      notes: notes || '',
      timestamp: new Date().toISOString()
    });
    state.lgpdConsentLog = state.lgpdConsentLog.slice(0, 50);
  }

  function buildSubscriptionRecord({ planKey, email, phone, paymentMethod, consentAccepted }) {
    const rule = PLAN_RULES[planKey] || PLAN_RULES.monthly;
    const startDate = todayISO();
    const expirationDate = addDaysISO(startDate, rule.durationDays);
    const alertDate = addDaysISO(startDate, rule.alertOnDay);
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPhone = normalizePhoneBR(phone);
    const method = paymentMethod === 'pix' ? 'pix' : 'card';

    return {
      subscriptionId: `sub_${Date.now()}`,
      planId: rule.id,
      planLabel: rule.label,
      paymentMethod: method,
      status: 'active_pending_backend_sync',
      startDate,
      alertDate,
      expirationDate,
      alertRuleSummary: rule.summary,
      contact: { email: cleanEmail, whatsapp: cleanPhone },
      notifications: {
        whatsappEnabled: Boolean(consentAccepted && cleanPhone),
        emailEnabled: Boolean(consentAccepted && cleanEmail),
        optedOut: false
      },
      lgpd: {
        consentGiven: Boolean(consentAccepted),
        consentTimestamp: new Date().toISOString(),
        policyVersion: LGPD_POLICY_VERSION
      }
    };
  }

  async function syncSubscriptionWithBackend(record) {
    const isTrial = record.planId === 'trial_7d';
    try {
      const res = await fetch(SUBSCRIPTION_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscriptionId: record.subscriptionId,
          planId: record.planId,
          planName: record.planLabel,
          mode: isTrial ? 'trial' : 'upgrade',
          isTrial,
          paymentMethod: record.paymentMethod,
          startDate: record.startDate,
          alertDate: record.alertDate,
          expirationDate: record.expirationDate,
          email: record.contact.email,
          phone: record.contact.whatsapp,
          whatsapp: record.contact.whatsapp,
          whatsappConsent: Boolean(record.lgpd && record.lgpd.consentGiven),
          lgpd: record.lgpd
        })
      });
      return { synced: res.ok };
    } catch (_) {
      return { synced: false };
    }
  }

  function renderSubscriptionsSection() {
    const banner = document.getElementById('trial-status-text');
    const sub = state.subscription;
    if (banner) {
      if (!sub) {
        banner.textContent = 'Teste grátis de 7 dias disponível para ativação.';
      } else if (sub.notifications && sub.notifications.optedOut) {
        banner.textContent = `${sub.planLabel} — avisos LGPD revogados.`;
      } else {
        banner.textContent = `${sub.planLabel} ativo • Vencimento em ${formatDateBR(sub.expirationDate)} • Alerta em ${formatDateBR(sub.alertDate)}.`;
      }
    }

    const plansSection = document.getElementById('plans-section');
    if (!plansSection) return;

    let statusCard = document.getElementById('subscription-status-card');
    if (!statusCard) {
      statusCard = document.createElement('div');
      statusCard.id = 'subscription-status-card';
      statusCard.style.marginTop = '14px';
      plansSection.querySelector('.card')?.appendChild(statusCard);
    }

    if (!sub) {
      statusCard.innerHTML = '<div style="font-size:0.78rem;color:var(--text-secondary);">LGPD: dados protegidos e usados apenas para avisos de vencimento.</div>';
      return;
    }

    const optedOut = Boolean(sub.notifications && sub.notifications.optedOut);
    statusCard.innerHTML = `
      <div style="border:1px solid rgba(148,163,184,0.2);border-radius:10px;padding:10px 12px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;font-size:0.8rem;">
        <span><strong>${escapeHtml(sub.planLabel)}</strong> (${sub.paymentMethod === 'pix' ? 'Pix' : 'Cartão'}) • ${maskPhoneForUI(sub.contact?.whatsapp)} / ${maskEmailForUI(sub.contact?.email)}</span>
        <div style="display:flex;gap:10px;">
          ${!optedOut ? '<button type="button" id="revoke-lgpd-consent-btn" style="background:transparent;border:none;color:#fbbf24;text-decoration:underline;cursor:pointer;">Revogar avisos</button>' : ''}
          <button type="button" id="erase-local-sub-btn" style="background:transparent;border:none;color:#f87171;text-decoration:underline;cursor:pointer;">Apagar dados</button>
        </div>
      </div>
    `;

    document.getElementById('revoke-lgpd-consent-btn')?.addEventListener('click', async () => {
      sub.notifications = { whatsappEnabled: false, emailEnabled: false, optedOut: true, optedOutAt: new Date().toISOString() };
      recordLgpdConsent({ action: 'consent_revoked_opt_out', email: sub.contact?.email, phone: sub.contact?.whatsapp, planId: sub.planId });
      saveState();
      try {
        await fetch(LGPD_OPT_OUT_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ subscriptionId: sub.subscriptionId, policyVersion: LGPD_POLICY_VERSION })
        });
      } catch (_) {}
      renderSubscriptionsSection();
      notifyUser('Alertas desativados conforme LGPD.', 3000);
    });

    document.getElementById('erase-local-sub-btn')?.addEventListener('click', () => {
      state.subscription = null;
      state.lgpdConsentLog = [];
      saveState();
      renderSubscriptionsSection();
      notifyUser('Dados locais da assinatura removidos.', 2500);
    });
  }

  async function activatePlanFlow(planKey, paymentMethod) {
    const session = getSessionUser();
    const email = (session && session.email) || state.subscription?.contact?.email || 'cliente@exemplo.com';
    const phone = (session && session.phone) || state.subscription?.contact?.whatsapp || '11999999999';

    const record = buildSubscriptionRecord({
      planKey: resolvePlanKey(planKey),
      email,
      phone,
      paymentMethod,
      consentAccepted: true
    });

    state.subscription = record;
    recordLgpdConsent({ action: 'consent_granted_at_checkout', email, phone, planId: record.planId });
    saveState();

    const sync = await syncSubscriptionWithBackend(record);
    if (sync.synced) {
      record.status = 'active';
      saveState();
    }

    renderSubscriptionsSection();
    notifyUser(
      paymentMethod === 'pix'
        ? `Pix pronto para ${record.planLabel}! Alerta em ${formatDateBR(record.alertDate)}.`
        : `${record.planLabel} ativado! Alerta em ${formatDateBR(record.alertDate)}.`,
      4000
    );
  }

  function showVoiceResultPreview(transcript, parsed) {
    const box = document.getElementById('voice-result');
    if (!box) return;
    box.style.display = 'block';
    let span = document.getElementById('voice-transcript');
    if (!span) {
      span = document.createElement('span');
      span.id = 'voice-transcript';
      box.appendChild(span);
    }
    span.textContent = parsed
      ? `"${transcript}" → ${parsed.description} (${formatBRL(parsed.amount)}${parsed.totalInstallments > 1 ? ` em ${parsed.totalInstallments}x` : ''})`
      : `"${transcript}"`;
  }

  function setVoiceRecordingUI(isRecording) {
    state.isRecording = Boolean(isRecording);
    const btn = getVoiceButton();
    const wave = document.getElementById('voice-wave');
    if (btn) {
      btn.classList.toggle('is-recording', state.isRecording);
      btn.setAttribute('aria-pressed', state.isRecording ? 'true' : 'false');
    }
    if (wave) wave.classList.toggle('active', state.isRecording);
  }

  function parseVoiceTransaction(rawTranscript) {
    const txt = String(rawTranscript || '').trim();
    if (!txt) return null;
    const type = /\b(recebi|salário|salario|entrada|ganhei|freela|venda)\b/i.test(txt)
      ? 'income'
      : /\b(investi|investimento|tesouro|cdb|ação|acao|fii|cripto)\b/i.test(txt)
        ? 'investment'
        : 'expense';

    const instMatch = txt.match(/\b(\d{1,2})\s*(?:x|vezes|parcelas?)\b/i);
    const totalInstallments = instMatch ? Math.min(60, Math.max(1, parseInt(instMatch[1], 10))) : 1;

    const moneyMatch = txt.match(/(?:r\$\s*)?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?)/i);
    const amount = moneyMatch ? sanitizeReceiptAmount(parseCurrencyInput(moneyMatch[1])) : null;
    if (!amount) return null;

    const description =
      txt
        .replace(/\b(gastei|paguei|comprei|recebi|ganhei|investi|no\s+pix|no\s+crédito|em\s+\d+\s*(?:x|vezes|parcelas?))\b/gi, ' ')
        .replace(/\b(?:r\$\s*)?\d+(?:[.,]\d{1,2})?\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60) || (type === 'income' ? 'Entrada por Voz' : 'Lançamento por Voz');

    return { description, amount, type, category: type === 'income' ? 'Salário' : type === 'investment' ? 'Investimentos' : 'Outros', totalInstallments };
  }

  function addTransaction({ description, amount, type = 'expense', category = 'Outros', date = todayISO(), totalInstallments = 1, isPaid = true }) {
    const cleanAmount = sanitizeReceiptAmount(amount);
    if (!cleanAmount) return [];

    const now = Date.now();
    const sig = `${description}|${cleanAmount}|${totalInstallments}|${date}`;
    if (sig === lastReceiptSignature && now - lastReceiptTimestamp < 4000) return [];
    lastReceiptSignature = sig;
    lastReceiptTimestamp = now;

    const installments = Math.max(1, Math.min(60, parseInt(totalInstallments, 10) || 1));
    const created = [];

    if (installments > 1) {
      const base = Number((cleanAmount / installments).toFixed(2));
      const diff = Number((cleanAmount - base * installments).toFixed(2));
      for (let i = 1; i <= installments; i++) {
        created.push({
          id: `tx_${now}_${i}_${Math.random().toString(36).slice(2, 6)}`,
          description: String(description || 'Lançamento').trim(),
          amount: i === installments ? Number((base + diff).toFixed(2)) : base,
          type,
          category,
          date: addMonthsISO(date, i - 1),
          installmentNumber: i,
          totalInstallments: installments,
          isPaid: i === 1 ? Boolean(isPaid) : false
        });
      }
      state.transactions.unshift(...created);
    } else {
      const tx = {
        id: `tx_${now}_${Math.random().toString(36).slice(2, 6)}`,
        description: String(description || 'Lançamento').trim(),
        amount: cleanAmount,
        type,
        category,
        date: String(date || todayISO()).slice(0, 10),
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

  function stopVoiceRecognition() {
    if (activeRecognition) {
      try { activeRecognition.stop(); } catch (_) {}
      activeRecognition = null;
    }
    setVoiceRecordingUI(false);
    resetVoicePrompt();
  }

  function startVoiceRecognition() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      notifyUser('Reconhecimento de voz não suportado neste navegador.', 3500);
      return;
    }
    if (state.isRecording || activeRecognition) {
      stopVoiceRecognition();
      return;
    }
    voiceTranscriptBuffer = '';
    const rec = new SpeechRec();
    rec.lang = 'pt-BR';
    rec.interimResults = true;
    activeRecognition = rec;
    setVoiceRecordingUI(true);
    notifyUser('Ouvindo... fale descrição e valor.', 0);

    rec.onresult = (event) => {
      let text = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        text += event.results[i]?.[0]?.transcript || '';
      }
      voiceTranscriptBuffer = text.trim();
      showVoiceResultPreview(voiceTranscriptBuffer, parseVoiceTransaction(voiceTranscriptBuffer));
    };
    rec.onerror = () => {
      stopVoiceRecognition();
      notifyUser('Não foi possível capturar o áudio.', 3500);
    };
    rec.onend = () => {
      const spoken = voiceTranscriptBuffer;
      voiceTranscriptBuffer = '';
      stopVoiceRecognition();
      const parsed = parseVoiceTransaction(spoken);
      if (!parsed) {
        if (spoken) notifyUser(`Ouvi "${spoken}", mas não identifiquei o valor.`, 3500);
        return;
      }
      addTransaction({ ...parsed, date: todayISO(), isPaid: true });
      notifyUser(`Lançado por voz: ${parsed.description} (${formatBRL(parsed.amount)}).`, 3500);
    };
    rec.start();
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

  function switchSection(sectionId) {
    document.querySelectorAll('.app-section').forEach((sec) => {
      sec.style.display = sec.id === sectionId ? (sec.id === 'dashboard-section' ? 'flex' : 'block') : 'none';
    });
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.section === sectionId);
    });
  }

  function bindEvents() {
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.section) switchSection(btn.dataset.section);
      });
    });

    document.getElementById('show-register-btn')?.addEventListener('click', () => {
      document.getElementById('login-form').style.display = 'none';
      document.getElementById('register-form').style.display = 'block';
    });

    document.getElementById('show-login-btn')?.addEventListener('click', () => {
      document.getElementById('register-form').style.display = 'none';
      document.getElementById('login-form').style.display = 'block';
    });

    document.getElementById('login-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const email = document.getElementById('login-email')?.value || '';
      setSessionUser({ email });
      state = loadState();
      renderAll();
      notifyUser('Sessão iniciada.', 2500);
    });

    document.getElementById('register-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('reg-name')?.value || '';
      const email = document.getElementById('reg-email')?.value || '';
      const phone = document.getElementById('reg-phone')?.value || '';
      setSessionUser({ name, email, phone });
      state = loadState();
      renderAll();
      notifyUser('Conta criada com sucesso.', 2500);
    });

    document.getElementById('logout-btn')?.addEventListener('click', () => {
      setSessionUser(null);
      notifyUser('Você saiu da conta.', 2500);
    });

    document.getElementById('toggle-balance-btn')?.addEventListener('click', () => {
      state.hideBalance = !state.hideBalance;
      saveState();
      renderAll();
    });

    const dateInput = document.getElementById('date');
    if (dateInput && !dateInput.value) dateInput.value = todayISO();

    document.getElementById('transaction-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const description = document.getElementById('description')?.value || '';
      const amount = document.getElementById('amount')?.value || '';
      const date = document.getElementById('date')?.value || todayISO();
      const type = document.getElementById('type')?.value || 'expense';
      const category = document.getElementById('category')?.value || 'Outros';
      const totalInstallments = document.getElementById('installments')?.value || 1;

      const created = addTransaction({ description, amount, type, category, date, totalInstallments, isPaid: true });
      if (!created.length) {
        notifyUser('Informe um valor válido maior que zero.', 3000);
        return;
      }
      e.target.reset();
      if (dateInput) dateInput.value = todayISO();
      notifyUser('Lançamento adicionado.', 2500);
    });

    document.getElementById('filter-start-date')?.addEventListener('change', (e) => {
      state.filterStartDate = e.target.value || '';
      renderTransactions();
    });
    document.getElementById('filter-end-date')?.addEventListener('change', (e) => {
      state.filterEndDate = e.target.value || '';
      renderTransactions();
    });
    document.getElementById('clear-filter-btn')?.addEventListener('click', () => {
      state.filterStartDate = '';
      state.filterEndDate = '';
      const s = document.getElementById('filter-start-date');
      const en = document.getElementById('filter-end-date');
      if (s) s.value = '';
      if (en) en.value = '';
      renderTransactions();
    });
    document.getElementById('print-report-btn')?.addEventListener('click', () => window.print());

    document.getElementById('goal-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = (document.getElementById('goal-title')?.value || '').trim();
      const targetAmount = sanitizeReceiptAmount(document.getElementById('goal-target')?.value);
      if (!name || !targetAmount) {
        notifyUser('Preencha nome e valor alvo da meta.', 3000);
        return;
      }
      state.goals.push({ id: `goal_${Date.now()}`, name, targetAmount, savedAmount: 0, linkMode: 'manual' });
      saveState();
      e.target.reset();
      renderGoals();
      notifyUser('Meta salva.', 2500);
    });

    getVoiceButton()?.addEventListener('click', (e) => {
      e.preventDefault();
      startVoiceRecognition();
    });

    document.getElementById('start-trial-7d-btn')?.addEventListener('click', () => {
      activatePlanFlow('trial_7d', 'card');
    });

    document.getElementById('copy-pix-btn')?.addEventListener('click', async () => {
      const pixVal = document.getElementById('pix-key-input')?.value || '';
      try {
        await navigator.clipboard.writeText(pixVal);
      } catch (_) {}
      await activatePlanFlow(getSelectedHtmlPlanKey(), 'pix');
    });

    document.getElementById('confirm-card-btn')?.addEventListener('click', async () => {
      const num = (document.getElementById('card-number')?.value || '').replace(/\D/g, '');
      if (num.length < 8) {
        notifyUser('Informe os dados do cartão para confirmar.', 3000);
        return;
      }
      await activatePlanFlow(getSelectedHtmlPlanKey(), 'card');
    });

    document.getElementById('scan-receipt-btn')?.addEventListener('click', async () => {
      const input = document.getElementById('receipt-file-input');
      const file = input && input.files && input.files[0];
      if (!file) {
        notifyUser('Selecione uma imagem ou PDF de comprovante.', 3000);
        return;
      }
      notifyUser('Processando comprovante...', 0);
      const tesseract = typeof window.ensureTesseractLoaded === 'function' ? await window.ensureTesseractLoaded() : null;
      if (!tesseract || !file.type.startsWith('image/')) {
        notifyUser('OCR indisponível para este arquivo; lance manualmente.', 4000);
        return;
      }
      try {
        const res = await tesseract.recognize(file, 'por');
        const text = res?.data?.text || '';
        const match = text.match(/R\$\s*(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?)/i);
        const val = match ? sanitizeReceiptAmount(parseCurrencyInput(match[1])) : null;
        if (!val) {
          notifyUser('Não foi possível ler o valor no comprovante.', 3500);
          return;
        }
        document.getElementById('description').value = file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Comprovante';
        document.getElementById('amount').value = val.toFixed(2);
        notifyUser(`Valor detectado: ${formatBRL(val)}. Revise e adicione.`, 4000);
      } catch (_) {
        notifyUser('Falha ao ler o comprovante.', 3500);
      }
    });
  }

  function initApp() {
    bindEvents();
    renderAll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp, { once: true });
  } else {
    initApp();
  }
})();