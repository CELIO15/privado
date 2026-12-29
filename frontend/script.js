(() => {
  'use strict';

  const STORAGE_KEY = 'meu_financeiro_state_v1';
  const SESSION_KEY = 'meu_financeiro_session_v1';
  const ADMIN_KEY_STORAGE = 'meu_financeiro_admin_key_v1';
  const SUBSCRIPTION_ENDPOINT = '/api/subscriptions/checkout';
  const LGPD_POLICY_VERSION = '1.0';

  const EXAMPLE_EMAILS = new Set([
    'cliente@exemplo.com',
    'exemplo@exemplo.com',
    'voce@dominio.com',
    'seu@email.com'
  ]);

  const GOAL_PRESETS = [
    'Reserva de emergência',
    'Viagem',
    'Carro próprio',
    'Casa própria',
    'Quitar dívidas',
    'Estudos / Curso',
    'Setup / Equipamento'
  ];

  const PLAN_RULES = {
    trial_7d: {
      id: 'trial_7d',
      label: 'Teste Grátis (7 Dias)',
      priceBRL: 0,
      durationDays: 7,
      alertOnDay: 6,
      summary: '7 dias grátis com aviso no 6º dia.'
    },
    monthly: {
      id: 'monthly',
      label: 'Plano Mensal',
      priceBRL: 19.9,
      durationDays: 30,
      alertOnDay: 27,
      summary: 'R$ 19,90/mês com aviso prévio.'
    },
    annual: {
      id: 'annual',
      label: 'Plano Anual',
      priceBRL: 149.9,
      durationDays: 365,
      alertOnDay: 358,
      summary: 'R$ 149,90/ano com aviso prévio.'
    }
  };

  let activeRecognition = null;
  let voiceTranscriptBuffer = '';
  let lastReceiptSignature = '';
  let lastReceiptTimestamp = 0;
  let pendingCheckoutPlanKey = null;
  let isScanningReceipt = false;
  let checkoutContactValidated = false;

  const defaultState = () => ({
    transactions: [],
    goals: [],
    monthlyLimit: 0,
    hideBalance: false,
    revenuePeriod: 'all',
    filterStartDate: '',
    filterEndDate: '',
    subscription: null,
    lastNotificationDispatch: null,
    lgpdConsentLog: [],
    isRecording: false
  });

  const state = loadState();

  function todayISO() {
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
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

  function diffDaysISO(fromISO, toISO) {
    const a = new Date(`${String(fromISO || todayISO()).slice(0, 10)}T12:00:00`);
    const b = new Date(`${String(toISO || todayISO()).slice(0, 10)}T12:00:00`);
    return Math.round((b.getTime() - a.getTime()) / 86400000);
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

  function formatDateTimeBR(isoDate) {
    const d = new Date(isoDate);
    if (!Number.isFinite(d.getTime())) return '-';
    return d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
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
    const digits = String(raw ?? '').replace(/\D/g, '');
    if (digits.length === 13 && digits.startsWith('55')) return digits.slice(2);
    if (digits.length === 12 && digits.startsWith('55')) return digits.slice(2);
    return digits;
  }

  function formatPhoneBRInput(raw) {
    const d = normalizePhoneBR(raw).slice(0, 11);
    if (!d) return '';
    if (d.length <= 2) return `(${d}`;
    const ddd = d.slice(0, 2);
    const rest = d.slice(2);
    if (rest.length <= 4) return `(${ddd}) ${rest}`;
    if (rest.length <= 8) return `(${ddd}) ${rest.slice(0, 4)}-${rest.slice(4)}`;
    return `(${ddd}) ${rest.slice(0, 5)}-${rest.slice(5)}`;
  }

  function isValidEmail(email) {
    const s = String(email ?? '').trim().toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
  }

  function isValidPhoneBR(phone) {
    const d = normalizePhoneBR(phone);
    return d.length === 10 || d.length === 11;
  }

  function maskEmailForUI(email) {
    const s = String(email ?? '').trim();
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
    const cleaned = String(raw ?? '')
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

  function getAdminApiKey() {
    try {
      return sessionStorage.getItem(ADMIN_KEY_STORAGE) || '';
    } catch (_) {
      return '';
    }
  }

  function setAdminApiKey(key) {
    try {
      if (!key) sessionStorage.removeItem(ADMIN_KEY_STORAGE);
      else sessionStorage.setItem(ADMIN_KEY_STORAGE, String(key).trim());
    } catch (_) {}
  }

  function getUserStorageKey() {
    const session = getSessionUser();
    const email = session && session.email ? String(session.email).toLowerCase() : 'guest';
    return `${STORAGE_KEY}:${email}`;
  }

  function sanitizeLoadedState(loaded) {
    const merged = { ...defaultState(), ...(loaded || {}) };
    if (!['all', 'year', 'month', 'day'].includes(merged.revenuePeriod)) {
      merged.revenuePeriod = 'all';
    }
    const subEmail = String(merged.subscription?.contact?.email ?? '').trim().toLowerCase();
    if (subEmail && EXAMPLE_EMAILS.has(subEmail)) {
      merged.subscription = {
        ...merged.subscription,
        contact: {
          ...merged.subscription.contact,
          email: ''
        }
      };
    }
    return merged;
  }

  function loadState() {
    try {
      const key = getUserStorageKey();
      const raw = localStorage.getItem(key);
      if (!raw) return defaultState();
      return sanitizeLoadedState(JSON.parse(raw));
    } catch (_) {
      return defaultState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(getUserStorageKey(), JSON.stringify(state));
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
    toast.textContent = String(message ?? '');
    toast.style.display = 'block';

    const statusEl = document.getElementById('voice-status');
    if (statusEl && /ouvindo|microfone|voz|áudio|audio|falha|permissão|comprovante|enviado|lançado/i.test(String(message ?? ''))) {
      statusEl.textContent = String(message ?? '');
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

  function computeAccumulatedRevenue(period = state.revenuePeriod) {
    const today = todayISO();
    const yearPrefix = today.slice(0, 4);
    const monthPrefix = today.slice(0, 7);
    let total = 0;
    let count = 0;

    for (const tx of state.transactions || []) {
      if (tx.type !== 'income') continue;
      const d = String(tx.date || '').slice(0, 10);
      if (period === 'year' && !d.startsWith(yearPrefix)) continue;
      if (period === 'month' && !d.startsWith(monthPrefix)) continue;
      if (period === 'day' && d !== today) continue;
      total += Number(tx.amount) || 0;
      count += 1;
    }

    const labels = {
      all: 'Geral',
      year: `Ano ${yearPrefix}`,
      month: `Mês ${formatDateBR(today).slice(3)}`,
      day: `Hoje (${formatDateBR(today)})`
    };

    return {
      total: Number(total.toFixed(2)),
      count,
      label: labels[period] || 'Geral'
    };
  }

  function getTrialCountdownInfo(sub) {
    if (!sub || sub.status === 'pending_pix_confirmation') return null;
    if (sub.planId !== 'trial_7d' && sub.paymentMethod !== 'trial') return null;

    const today = todayISO();
    const daysLeft = diffDaysISO(today, sub.expirationDate);
    if (daysLeft < 0) {
      return {
        expired: true,
        daysLeft: 0,
        badgeText: 'Teste encerrado',
        detailText: `Venceu em ${formatDateBR(sub.expirationDate)}`
      };
    }
    if (daysLeft === 0) {
      return {
        expired: false,
        daysLeft: 0,
        badgeText: 'Vence hoje',
        detailText: 'Último dia do teste grátis'
      };
    }
    return {
      expired: false,
      daysLeft,
      badgeText: `${daysLeft} ${daysLeft === 1 ? 'dia restante' : 'dias restantes'}`,
      detailText: `Vence em ${formatDateBR(sub.expirationDate)}`
    };
  }

  function renderAuthVisibility() {
    const authScreen = document.getElementById('auth-screen');
    const appScreen = document.getElementById('app-screen');
    if (authScreen && appScreen) {
      authScreen.style.display = 'none';
      appScreen.style.display = 'flex';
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
    const mode = ['manual', 'balance', 'income'].includes(goal.linkMode) ? goal.linkMode : 'manual';
    return {
      id: goal.id || `goal_${Date.now()}`,
      name: goal.name || goal.title || 'Reserva de emergência',
      targetAmount: Math.max(0, Number(goal.targetAmount ?? goal.target ?? 0) || 0),
      savedAmount: Math.max(0, Number(goal.savedAmount || 0) || 0),
      linkMode: mode
    };
  }

  function ensureGoalFormEnhancements() {
    const form = document.getElementById('goal-form');
    if (!form) return;

    const titleInput = document.getElementById('goal-title');
    if (titleInput && !document.getElementById('goal-preset-select')) {
      const presetWrap = document.createElement('div');
      presetWrap.className = 'form-group';
      const optionsHtml = [
        '<option value="">Escolha uma conquista padrão...</option>',
        ...GOAL_PRESETS.map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`),
        '<option value="__custom__">Personalizada (digitar conquista)</option>'
      ].join('');
      presetWrap.innerHTML = `
        <label for="goal-preset-select">Conquista Padrão</label>
        <select id="goal-preset-select">${optionsHtml}</select>
      `;
      const titleGroup = titleInput.closest('.form-group') || titleInput.parentElement;
      if (titleGroup) form.insertBefore(presetWrap, titleGroup);

      const presetSelect = document.getElementById('goal-preset-select');
      presetSelect.addEventListener('change', () => {
        const val = presetSelect.value;
        if (!val) return;
        if (val === '__custom__') {
          titleInput.value = '';
          titleInput.focus();
        } else {
          titleInput.value = val;
        }
      });
    }

    if (!document.getElementById('goal-link-mode')) {
      const submitBtn = form.querySelector('button[type="submit"]');
      const group = document.createElement('div');
      group.className = 'form-group';
      group.innerHTML = `
        <label for="goal-link-mode">Origem do Progresso</label>
        <select id="goal-link-mode">
          <option value="manual">Manual (aportes)</option>
          <option value="balance">Saldo Atual</option>
          <option value="income">Entradas Totais</option>
        </select>
      `;
      if (submitBtn) form.insertBefore(group, submitBtn);
      else form.appendChild(group);
    }
  }

  function promptGoalNameFromPresets(currentName) {
    const listText = GOAL_PRESETS.map((p, i) => `${i + 1} - ${p}`).join('\n');
    const raw = window.prompt(
      `Escolha o número da conquista ou digite o nome (ex.: Viagem, Carro):\n${listText}`,
      currentName || GOAL_PRESETS[0]
    );
    if (raw === null) return null;
    const trimmed = String(raw).trim();
    const num = parseInt(trimmed, 10);
    if (Number.isFinite(num) && num >= 1 && num <= GOAL_PRESETS.length) {
      return GOAL_PRESETS[num - 1];
    }
    if (!trimmed || /^\d+([.,]\d+)?$/.test(trimmed)) {
      notifyUser('Digite o nome da conquista (ex.: Viagem, Carro), não apenas um valor.', 3500);
      return null;
    }
    return trimmed.slice(0, 50);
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

  function renderHomeSubscriptionAlert() {
    const banner = document.getElementById('home-subscription-banner');
    const badgeEl = document.getElementById('home-sub-badge');
    const textEl = document.getElementById('home-sub-text');
    const countdownEl = document.getElementById('home-trial-countdown');
    const infoEl = document.getElementById('home-sub-dispatch-info');
    if (!banner || !badgeEl || !textEl) return;

    const meta = getSubscriptionAlertMeta(state.subscription);
    const palette = {
      info: { border: 'rgba(56,189,248,0.4)', bg: 'rgba(14,165,233,0.12)', badge: '#38bdf8' },
      ok: { border: 'rgba(52,211,153,0.4)', bg: 'rgba(16,185,129,0.12)', badge: '#34d399' },
      warn: { border: 'rgba(251,191,36,0.5)', bg: 'rgba(245,158,11,0.16)', badge: '#fbbf24' },
      danger: { border: 'rgba(248,113,113,0.5)', bg: 'rgba(239,68,68,0.16)', badge: '#f87171' },
      muted: { border: 'rgba(148,163,184,0.35)', bg: 'rgba(148,163,184,0.12)', badge: '#94a3b8' }
    }[meta.tone] || { border: 'rgba(56,189,248,0.4)', bg: 'rgba(14,165,233,0.12)', badge: '#38bdf8' };

    banner.style.borderColor = palette.border;
    banner.style.background = palette.bg;
    badgeEl.style.background = palette.badge;
    badgeEl.textContent = meta.badge;
    textEl.textContent = meta.message;

    const countdown = getTrialCountdownInfo(state.subscription);
    if (countdownEl) {
      if (countdown) {
        countdownEl.style.display = 'inline-flex';
        countdownEl.textContent = countdown.badgeText;
        countdownEl.style.color = countdown.expired ? '#fca5a5' : countdown.daysLeft <= 1 ? '#fde68a' : '#6ee7b7';
        countdownEl.style.borderColor = countdown.expired ? 'rgba(248,113,113,0.5)' : countdown.daysLeft <= 1 ? 'rgba(251,191,36,0.5)' : 'rgba(52,211,153,0.55)';
      } else {
        countdownEl.style.display = 'none';
      }
    }

    if (infoEl) {
      const dispatchSummary = state.lastNotificationDispatch?.channelsSummary;
      const contact = state.subscription?.contact;
      const contactPart = contact ? `Destino: ${maskPhoneForUI(contact.whatsapp)} / ${maskEmailForUI(contact.email)}` : 'Sem contato ativado ainda.';
      infoEl.textContent = dispatchSummary ? `${contactPart} • ${dispatchSummary}` : contactPart;
    }
  }

  function renderDashboard() {
    renderHomeSubscriptionAlert();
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

    const revenue = computeAccumulatedRevenue(state.revenuePeriod);
    setTxt('revenue-accumulated-value', mask(revenue.total));
    setTxt('revenue-period-label', revenue.label);
    document.querySelectorAll('.revenue-period-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.period === state.revenuePeriod);
    });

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
              <button
                type="button"
                class="delete-tx-btn"
                data-delete-id="${escapeHtml(tx.id)}"
                title="Excluir lançamento"
                aria-label="Excluir lançamento"
                style="background:transparent;border:none;color:#94a3b8;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:5px;border-radius:6px;"
              >${trashIconSvg}</button>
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

  function groupInstallments() {
    const groups = new Map();
    for (const tx of state.transactions || []) {
      const total = Number(tx.totalInstallments) || 0;
      if (total <= 1) continue;
      const key = tx.installmentGroupId || `${tx.description}__${total}__${tx.type}`;
      if (!groups.has(key)) {
        groups.set(key, {
          key,
          description: tx.description || 'Compra parcelada',
          category: tx.category || 'Outros',
          type: tx.type || 'expense',
          totalInstallments: total,
          items: []
        });
      }
      groups.get(key).items.push(tx);
    }

    return [...groups.values()].map((g) => {
      g.items.sort((a, b) => (Number(a.installmentNumber) || 0) - (Number(b.installmentNumber) || 0) || String(a.date || '').localeCompare(String(b.date || '')));
      const totalAmount = g.items.reduce((s, it) => s + (Number(it.amount) || 0), 0);
      const paidItems = g.items.filter((it) => Boolean(it.isPaid));
      const pendingItems = g.items.filter((it) => !Boolean(it.isPaid));
      const paidAmount = paidItems.reduce((s, it) => s + (Number(it.amount) || 0), 0);
      const remainingAmount = Math.max(0, totalAmount - paidAmount);
      const nextPending = pendingItems[0] || null;
      const lastPaid = paidItems.length ? paidItems[paidItems.length - 1] : null;
      const progressPct = g.items.length ? Math.round((paidItems.length / g.items.length) * 100) : 0;

      return {
        ...g,
        totalAmount: Number(totalAmount.toFixed(2)),
        paidAmount: Number(paidAmount.toFixed(2)),
        remainingAmount: Number(remainingAmount.toFixed(2)),
        paidCount: paidItems.length,
        remainingCount: pendingItems.length,
        nextPending,
        lastPaid,
        progressPct
      };
    });
  }

  function renderInstallments() {
    const listEl = document.getElementById('installments-list');
    if (!listEl) return;

    const groups = groupInstallments();
    if (!groups.length) {
      listEl.innerHTML = '<p style="color:var(--text-secondary);font-size:0.9rem;margin:0;">Nenhuma compra parcelada cadastrada.</p>';
      return;
    }

    const mask = (v) => (state.hideBalance ? 'R$ ••••' : formatBRL(v));

    listEl.innerHTML = groups
      .map((g) => {
        const done = g.remainingCount === 0;
        const statusColor = done ? '#34d399' : '#fbbf24';
        const statusText = done ? 'Quitada' : `${g.remainingCount} restante(s)`;
        const nextDue = g.nextPending ? `Próx. venc.: ${formatDateBR(g.nextPending.date)}` : 'Todas pagas';

        return `
          <div class="card" style="margin:0;padding:15px;display:flex;flex-direction:column;gap:10px;">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
              <div>
                <strong style="font-size:0.98rem;">${escapeHtml(g.description)}</strong>
                <div style="font-size:0.78rem;color:var(--text-secondary);">${escapeHtml(g.category)} • ${g.paidCount}/${g.totalInstallments} pagas</div>
              </div>
              <span style="color:${statusColor};font-size:0.8rem;font-weight:700;white-space:nowrap;">${statusText}</span>
            </div>

            <div style="width:100%;height:7px;background:rgba(255,255,255,0.08);border-radius:999px;overflow:hidden;">
              <div style="width:${g.progressPct}%;height:100%;background:${done ? '#10b981' : '#f59e0b'};transition:width 0.2s ease;"></div>
            </div>

            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;font-size:0.8rem;color:var(--text-secondary);">
              <div>Total<br><strong style="color:var(--text-primary);">${mask(g.totalAmount)}</strong></div>
              <div>Pago<br><strong style="color:#34d399;">${mask(g.paidAmount)}</strong></div>
              <div>Resta<br><strong style="color:#fbbf24;">${mask(g.remainingAmount)}</strong></div>
            </div>

            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:2px;">
              <span style="font-size:0.78rem;color:var(--text-secondary);">${nextDue}</span>
              <div style="display:flex;gap:6px;">
                ${g.nextPending ? `<button type="button" class="pay-next-installment-btn btn-primary" data-tx-id="${escapeHtml(g.nextPending.id)}" style="padding:6px 11px;font-size:0.8rem;">Pagar 1 Parcela</button>` : ''}
                ${g.lastPaid ? `<button type="button" class="undo-installment-btn btn-secondary" data-tx-id="${escapeHtml(g.lastPaid.id)}" style="padding:6px 10px;font-size:0.8rem;">Desfazer</button>` : ''}
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('.pay-next-installment-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tx = state.transactions.find((t) => t.id === btn.dataset.txId);
        if (!tx) return;
        tx.isPaid = true;
        saveState();
        renderInstallments();
        renderTransactions();
        notifyUser(`Parcela ${tx.installmentNumber}/${tx.totalInstallments} de "${tx.description}" marcada como paga.`, 2500);
      });
    });

    listEl.querySelectorAll('.undo-installment-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tx = state.transactions.find((t) => t.id === btn.dataset.txId);
        if (!tx) return;
        tx.isPaid = false;
        saveState();
        renderInstallments();
        renderTransactions();
        notifyUser(`Parcela ${tx.installmentNumber}/${tx.totalInstallments} revertida para pendente.`, 2500);
      });
    });
  }

  function renderGoals() {
    ensureGoalFormEnhancements();
    const listEl = document.getElementById('goals-list');
    if (!listEl) return;

    const { balance, referenceIncome } = computeSummary();
    if (!Array.isArray(state.goals) || !state.goals.length) {
      listEl.innerHTML = '<p style="color:var(--text-secondary);font-size:0.9rem;">Nenhuma meta cadastrada ainda.</p>';
      return;
    }

    const mask = (v) => (state.hideBalance ? 'R$ ••••' : formatBRL(v));
    const modeLabel = { manual: 'Manual', balance: 'Saldo Atual', income: 'Entradas' };

    listEl.innerHTML = state.goals
      .map((raw, idx) => {
        const g = normalizeGoal(raw);
        const target = Math.max(0, g.targetAmount);
        const current =
          g.linkMode === 'balance'
            ? Math.max(0, balance)
            : g.linkMode === 'income'
              ? Math.max(0, referenceIncome)
              : g.savedAmount;
        const pct = target > 0 ? Math.min(100, Math.max(0, Math.round((current / target) * 100))) : 0;
        const remaining = Math.max(0, target - current);

        return `
          <div class="card goal-card" style="margin:0;padding:14px 16px;display:flex;flex-direction:column;gap:8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <strong>${escapeHtml(g.name)}</strong>
              <span style="font-size:0.78rem;color:#93c5fd;font-weight:700;">${pct}% • ${modeLabel[g.linkMode]}</span>
            </div>
            <div style="font-size:0.84rem;color:var(--text-secondary);">
              ${mask(current)} de ${target > 0 ? mask(target) : 'Sem alvo'} ${target > 0 ? `• Falta ${mask(remaining)}` : ''}
            </div>
            <div style="width:100%;height:8px;background:rgba(255,255,255,0.08);border-radius:999px;overflow:hidden;">
              <div style="width:${pct}%;height:100%;background:${pct >= 100 ? '#10b981' : '#3b82f6'};transition:width 0.2s ease;"></div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:2px;">
              ${g.linkMode === 'manual' ? `<button type="button" class="goal-add-btn btn-secondary" data-goal-idx="${idx}" style="padding:5px 10px;font-size:0.78rem;">+ Aportar</button>` : ''}
              <button type="button" class="goal-edit-name-btn btn-secondary" data-goal-idx="${idx}" style="padding:5px 10px;font-size:0.78rem;">Editar meta</button>
              <button type="button" class="goal-edit-target-btn btn-secondary" data-goal-idx="${idx}" style="padding:5px 10px;font-size:0.78rem;">Editar alvo</button>
              <button type="button" class="goal-delete-btn" data-goal-idx="${idx}" style="background:transparent;border:1px solid rgba(248,113,113,0.35);color:#f87171;padding:5px 10px;border-radius:6px;font-size:0.78rem;cursor:pointer;">Excluir</button>
            </div>
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('.goal-add-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.goalIdx);
        const goal = state.goals[idx];
        if (!goal) return;
        const raw = window.prompt('Valor do aporte (R$):', '100');
        const val = sanitizeReceiptAmount(parseCurrencyInput(raw));
        if (!val) return;
        const norm = normalizeGoal(goal);
        state.goals[idx] = { ...norm, savedAmount: Number((norm.savedAmount + val).toFixed(2)) };
        saveState();
        renderGoals();
        notifyUser(`Aporte de ${formatBRL(val)} registrado em "${norm.name}".`, 2500);
      });
    });

    listEl.querySelectorAll('.goal-edit-name-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.goalIdx);
        const goal = state.goals[idx];
        if (!goal) return;
        const norm = normalizeGoal(goal);
        const nextName = promptGoalNameFromPresets(norm.name);
        if (!nextName) return;
        state.goals[idx] = { ...norm, name: nextName };
        saveState();
        renderGoals();
        notifyUser(`Conquista atualizada para "${nextName}".`, 2500);
      });
    });

    listEl.querySelectorAll('.goal-edit-target-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.goalIdx);
        const goal = state.goals[idx];
        if (!goal) return;
        const norm = normalizeGoal(goal);
        const raw = window.prompt('Novo valor alvo (R$):', String(norm.targetAmount || ''));
        const val = sanitizeReceiptAmount(parseCurrencyInput(raw));
        if (!val) return;
        state.goals[idx] = { ...norm, targetAmount: val };
        saveState();
        renderGoals();
        notifyUser(`Meta "${norm.name}" atualizada para ${formatBRL(val)}.`, 2500);
      });
    });

    listEl.querySelectorAll('.goal-delete-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.goalIdx);
        if (idx < 0 || idx >= state.goals.length) return;
        state.goals.splice(idx, 1);
        saveState();
        renderGoals();
        notifyUser('Meta removida.', 2500);
      });
    });
  }

  function resolvePlanKey(rawKey) {
    const k = String(rawKey ?? '').trim().toLowerCase();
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

  function setCheckoutFeedback(type, text) {
    const feedback = document.getElementById('checkout-contact-feedback');
    const emailInput = document.getElementById('checkout-email');
    const phoneInput = document.getElementById('checkout-whatsapp');

    const borderColor =
      type === 'ok' ? 'rgba(52,211,153,0.65)' : type === 'error' ? 'rgba(248,113,113,0.85)' : 'rgba(148,163,184,0.35)';

    if (emailInput) emailInput.style.borderColor = type === 'ok' ? '#34d399' : type === 'error' ? '#f87171' : '';
    if (phoneInput) phoneInput.style.borderColor = type === 'ok' ? '#34d399' : type === 'error' ? '#f87171' : '';

    if (feedback) {
      feedback.style.display = 'block';
      feedback.style.borderColor = borderColor;
      feedback.style.color = type === 'ok' ? '#6ee7b7' : type === 'error' ? '#fca5a5' : '#cbd5e1';
      feedback.style.background =
        type === 'ok' ? 'rgba(16,185,129,0.12)' : type === 'error' ? 'rgba(239,68,68,0.14)' : 'rgba(15,23,42,0.5)';
      feedback.textContent = String(text ?? '');
    }
  }

  function isExampleLikeValue(val, kind) {
    const s = String(val ?? '').trim().toLowerCase();
    if (!s) return false;
    if (EXAMPLE_EMAILS.has(s)) return true;
    if (s.startsWith('ex.:') || s.startsWith('exemplo') || s.includes('seu@') || s.includes('voce@dominio') || s.includes('@exemplo')) {
      return true;
    }
    if (kind === 'phone') {
      const digits = s.replace(/\D/g, '');
      return /^9{6,}$/.test(digits) || digits === '123456789' || digits === '11999999999';
    }
    return false;
  }

  function resolveCheckoutContact({ markValidated = false } = {}) {
    const session = getSessionUser() || {};
    const emailInput = document.getElementById('checkout-email') || document.getElementById('reg-email');
    const phoneInput = document.getElementById('checkout-whatsapp') || document.getElementById('reg-phone');

    const rawEmail = emailInput ? emailInput.value : session.email ?? state.subscription?.contact?.email ?? '';
    const rawPhone = phoneInput ? phoneInput.value : session.phone ?? state.subscription?.contact?.whatsapp ?? '';

    const cleanEmail = isExampleLikeValue(rawEmail, 'email') ? '' : String(rawEmail ?? '').trim().toLowerCase();
    const cleanPhone = isExampleLikeValue(rawPhone, 'phone') ? '' : normalizePhoneBR(rawPhone);

    const emailOk = isValidEmail(cleanEmail);
    const phoneOk = isValidPhoneBR(cleanPhone);

    if (!emailOk && !phoneOk) {
      checkoutContactValidated = false;
      const msg = 'E-mail inválido e WhatsApp inválido. Digite um e-mail válido e DDD + número (10 ou 11 dígitos).';
      setCheckoutFeedback('error', msg);
      return { ok: false, error: msg };
    }
    if (!emailOk) {
      checkoutContactValidated = false;
      const msg = 'E-mail inválido. Verifique o formato (ex.: voce@dominio.com).';
      setCheckoutFeedback('error', msg);
      emailInput?.focus();
      return { ok: false, error: msg };
    }
    if (!phoneOk) {
      checkoutContactValidated = false;
      const msg = 'WhatsApp inválido. Informe DDD + número com 10 ou 11 dígitos (ex.: (11) 91234-5678).';
      setCheckoutFeedback('error', msg);
      phoneInput?.focus();
      return { ok: false, error: msg };
    }

    if (markValidated) checkoutContactValidated = true;
    setCheckoutFeedback('ok', `Contato validado: ${maskEmailForUI(cleanEmail)} • ${maskPhoneForUI(cleanPhone)}. Pronto para ativar no checkout.`);
    return { ok: true, email: cleanEmail, phone: cleanPhone };
  }

  function attachGhostPlaceholder(input, ghostText, kind = 'text') {
    if (!input || !input.parentElement || input.dataset.ghostBound === '1') return;
    input.dataset.ghostBound = '1';

    const parent = input.parentElement;
    parent.style.position = 'relative';

    const ghost = document.createElement('span');
    ghost.className = 'mf-ghost-example';
    ghost.setAttribute('data-ghost-for', input.id || kind);
    ghost.textContent = String(ghostText ?? '');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.cssText = [
      'position:absolute',
      'left:12px',
      'top:50%',
      'transform:translateY(-50%)',
      'color:rgba(148,163,184,0.48)',
      'font-size:0.88rem',
      'pointer-events:none',
      'user-select:none',
      'white-space:nowrap',
      'transition:opacity 0.05s ease',
      'z-index:2'
    ].join(';');
    parent.appendChild(ghost);

    if (isExampleLikeValue(input.value, kind)) {
      input.value = '';
      input.defaultValue = '';
    }
    input.removeAttribute('placeholder');

    const hideGhost = () => {
      ghost.style.opacity = '0';
      ghost.style.display = 'none';
    };

    const syncGhost = () => {
      const val = String(input.value ?? '');
      if (isExampleLikeValue(val, kind) && !input.dataset.userTyped) {
        input.value = '';
        input.defaultValue = '';
      }
      const hasVal = String(input.value ?? '').trim().length > 0;
      ghost.style.display = hasVal ? 'none' : 'inline';
      ghost.style.opacity = hasVal ? '0' : '1';
    };

    syncGhost();

    const clearExampleOnEntry = () => {
      if (isExampleLikeValue(input.value, kind) && !input.dataset.userTyped) {
        input.value = '';
        input.defaultValue = '';
      }
      hideGhost();
    };

    input.addEventListener('pointerdown', clearExampleOnEntry);
    input.addEventListener('focus', clearExampleOnEntry);
    input.addEventListener('beforeinput', () => {
      input.dataset.userTyped = '1';
      clearExampleOnEntry();
    });
    input.addEventListener('keydown', (e) => {
      const key = String(e.key ?? '');
      if (key.length === 1 || key === 'Backspace' || key === 'Delete') {
        input.dataset.userTyped = '1';
        clearExampleOnEntry();
      }
    });
    input.addEventListener('input', () => {
      input.dataset.userTyped = '1';
      const val = String(input.value ?? '');
      if (val.length > 0) {
        hideGhost();
      } else {
        delete input.dataset.userTyped;
        syncGhost();
      }
    });
    input.addEventListener('change', () => {
      if (String(input.value ?? '').trim().length > 0) {
        input.dataset.userTyped = '1';
        hideGhost();
      }
    });
    input.addEventListener('animationstart', (e) => {
      if (e.animationName && String(e.animationName).includes('autofill')) {
        input.dataset.userTyped = '1';
        hideGhost();
      }
    });
    input.addEventListener('blur', syncGhost);

    if (kind === 'email') {
      let checks = 0;
      const autofillGuard = setInterval(() => {
        checks += 1;
        if (isExampleLikeValue(input.value, kind) && !input.dataset.userTyped) {
          input.value = '';
          input.defaultValue = '';
        }
        if (document.activeElement === input || input.dataset.userTyped === '1') {
          hideGhost();
        } else {
          syncGhost();
        }
        if (checks >= 12) clearInterval(autofillGuard);
      }, 250);
    }
  }

  function ensureCheckoutContactInputs() {
    const plansSection = document.getElementById('plans-section');
    if (!plansSection || document.getElementById('checkout-contact-box')) return;

    const card = plansSection.querySelector('.card');
    if (!card) return;

    const session = getSessionUser() || {};
    const rawInitialEmail = session.email ?? state.subscription?.contact?.email ?? '';
    const rawInitialPhone = session.phone ?? state.subscription?.contact?.whatsapp ?? '';
    const initialEmail = isExampleLikeValue(rawInitialEmail, 'email') ? '' : String(rawInitialEmail ?? '');
    const initialPhoneFormatted = isExampleLikeValue(rawInitialPhone, 'phone') ? '' : formatPhoneBRInput(rawInitialPhone);

    const box = document.createElement('div');
    box.id = 'checkout-contact-box';
    box.style.cssText =
      'border:1px solid rgba(56,189,248,0.45);background:linear-gradient(135deg,rgba(14,165,233,0.12),rgba(15,23,42,0.75));border-radius:12px;padding:14px;margin:14px 0;box-shadow:0 0 0 1px rgba(56,189,248,0.12);';
    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
        <div>
          <strong style="font-size:0.95rem;color:#f8fafc;">Confirmação de Contato para Avisos e Assinatura</strong>
          <div style="font-size:0.78rem;color:#cbd5e1;">Obrigatório para alertas de vencimento, recibo e LGPD.</div>
        </div>
        <span style="font-size:0.72rem;font-weight:700;padding:3px 9px;border-radius:999px;background:#38bdf8;color:#0f172a;">Etapa obrigatória</span>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;">
        <div class="form-group" style="margin:0;">
          <label for="checkout-email" style="font-weight:700;color:#e2e8f0;">E-mail para avisos *</label>
          <div style="position:relative;border-radius:8px;border:1px solid rgba(148,163,184,0.35);background:rgba(2,6,23,0.55);overflow:hidden;">
            <input id="checkout-email" name="mf_contact_email" type="email" autocomplete="off" data-lpignore="true" data-form-type="other" value="${escapeHtml(initialEmail)}" style="position:relative;z-index:1;width:100%;border:none;background:transparent;padding:9px 12px;color:#f8fafc;outline:none;" />
          </div>
        </div>
        <div class="form-group" style="margin:0;">
          <label for="checkout-whatsapp" style="font-weight:700;color:#e2e8f0;">WhatsApp (DDD + número) *</label>
          <div style="display:flex;align-items:center;border-radius:8px;border:1px solid rgba(148,163,184,0.35);background:rgba(2,6,23,0.55);overflow:hidden;">
            <span style="padding:9px 10px;font-size:0.84rem;font-weight:700;color:#93c5fd;background:rgba(56,189,248,0.12);border-right:1px solid rgba(148,163,184,0.25);user-select:none;">(DDD)</span>
            <div style="position:relative;flex:1;display:flex;align-items:center;">
              <input id="checkout-whatsapp" name="mf_contact_phone" type="tel" inputmode="numeric" autocomplete="off" data-lpignore="true" data-form-type="other" value="${escapeHtml(initialPhoneFormatted)}" style="position:relative;z-index:1;width:100%;border:none;background:transparent;padding:9px 12px;color:#f8fafc;outline:none;" />
            </div>
          </div>
        </div>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:12px;">
        <div id="checkout-contact-feedback" style="display:none;flex:1;min-width:220px;border:1px solid rgba(148,163,184,0.35);border-radius:8px;padding:8px 10px;font-size:0.8rem;font-weight:600;"></div>
        <button type="button" id="validate-checkout-contact-btn" class="btn-primary" style="padding:8px 14px;font-size:0.82rem;white-space:nowrap;">Validar contato</button>
      </div>
    `;

    const statusCard = document.getElementById('subscription-status-card');
    if (statusCard) card.insertBefore(box, statusCard);
    else card.appendChild(box);

    const emailInput = document.getElementById('checkout-email');
    const phoneInput = document.getElementById('checkout-whatsapp');

    attachGhostPlaceholder(emailInput, 'ex.: voce@dominio.com', 'email');
    attachGhostPlaceholder(phoneInput, 'ex.: 12345-6789', 'phone');

    attachGhostPlaceholder(document.getElementById('reg-email'), 'ex.: voce@dominio.com', 'email');
    attachGhostPlaceholder(document.getElementById('reg-phone'), 'ex.: (DDD) 12345-6789', 'phone');

    emailInput?.addEventListener('input', () => {
      checkoutContactValidated = false;
      resolveCheckoutContact({ markValidated: false });
    });

    phoneInput?.addEventListener('input', (e) => {
      const target = e.target;
      if (!target) return;
      const formatted = formatPhoneBRInput(target.value);
      if (target.value !== formatted) target.value = formatted;
      checkoutContactValidated = false;
      resolveCheckoutContact({ markValidated: false });
    });

    document.getElementById('validate-checkout-contact-btn')?.addEventListener('click', () => {
      const res = resolveCheckoutContact({ markValidated: true });
      if (!res.ok) {
        notifyUser(res.error, 3500);
        return;
      }
      const curSession = getSessionUser() || {};
      setSessionUser({ ...curSession, email: res.email, phone: res.phone });
      notifyUser('Contato validado! Agora clique em Ativar 7 Dias Grátis ou confirme o pagamento.', 3500);
    });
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

  function buildSubscriptionRecord({ planKey, email, phone, paymentMethod, consentAccepted, status }) {
    const rule = PLAN_RULES[planKey] || PLAN_RULES.monthly;
    const startDate = todayISO();
    const expirationDate = addDaysISO(startDate, rule.durationDays);
    const alertDate = addDaysISO(startDate, rule.alertOnDay);
    const cleanEmail = String(email ?? '').trim().toLowerCase();
    const cleanPhone = normalizePhoneBR(phone);
    const method = paymentMethod === 'pix' ? 'pix' : paymentMethod === 'trial' ? 'trial' : 'card';

    return {
      subscriptionId: `sub_${Date.now()}`,
      planId: rule.id,
      planLabel: rule.label,
      priceBRL: rule.priceBRL,
      paymentMethod: method,
      status: status || 'active_pending_backend_sync',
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
    const session = getSessionUser() || {};
    const expiresIso = new Date(`${record.expirationDate}T23:59:59.000Z`).toISOString();

    try {
      const res = await fetch(SUBSCRIPTION_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: session.name || record.contact.email.split('@')[0],
          subscriptionId: record.subscriptionId,
          planId: record.planId,
          planName: record.planLabel,
          priceBRL: record.priceBRL,
          mode: isTrial ? 'trial' : 'upgrade',
          isTrial,
          paymentMethod: record.paymentMethod,
          status: record.status,
          startDate: record.startDate,
          alertDate: record.alertDate,
          expirationDate: record.expirationDate,
          expiresAt: expiresIso,
          email: record.contact.email,
          phone: record.contact.whatsapp,
          whatsapp: record.contact.whatsapp,
          whatsappConsent: Boolean(record.lgpd && record.lgpd.consentGiven),
          lgpd: record.lgpd
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.dispatch) {
        state.lastNotificationDispatch = data.dispatch;
        saveState();
      }
      return { synced: res.ok, status: res.status, dispatch: data?.dispatch || null, error: data?.error || null };
    } catch (err) {
      return { synced: false, status: 0, dispatch: null, error: err?.message || 'Falha de rede' };
    }
  }

  function getSubscriptionAlertMeta(sub) {
    if (!sub) {
      return {
        tone: 'info',
        badge: 'Disponível',
        message: 'Período gratuito de 7 dias disponível para ativação.'
      };
    }

    if (sub.status === 'pending_pix_confirmation') {
      return {
        tone: 'warn',
        badge: 'PIX pendente',
        message: `Chave PIX copiada para ${sub.planLabel}. Aguardando confirmação do pagamento para ativar.`
      };
    }

    const optedOut = Boolean(sub.notifications && sub.notifications.optedOut);
    const today = todayISO();
    const daysToExp = diffDaysISO(today, sub.expirationDate);
    const daysToAlert = diffDaysISO(today, sub.alertDate);

    if (daysToExp < 0) {
      return {
        tone: 'danger',
        badge: 'Vencido',
        message: `${sub.planLabel} venceu em ${formatDateBR(sub.expirationDate)}. Renove ou faça upgrade para continuar.`
      };
    }

    if (optedOut) {
      return {
        tone: 'muted',
        badge: 'Avisos pausados',
        message: `${sub.planLabel} • Vence em ${formatDateBR(sub.expirationDate)} (${Math.max(0, daysToExp)}d) • Avisos LGPD revogados.`
      };
    }

    if (daysToAlert <= 0) {
      return {
        tone: 'warn',
        badge: 'Alerta de vencimento',
        message: `Atenção: seu ${sub.planLabel} vence em ${daysToExp} dia(s) (${formatDateBR(sub.expirationDate)}).`
      };
    }

    return {
      tone: 'ok',
      badge: 'Ativo',
      message: `${sub.planLabel} ativo • Vencimento em ${formatDateBR(sub.expirationDate)} • Alerta em ${formatDateBR(sub.alertDate)}.`
    };
  }

  function renderSubscriptionsSection() {
    const banner = document.getElementById('trial-status-text');
    const countdownEl = document.getElementById('plans-trial-countdown');
    const sub = state.subscription;
    const alertMeta = getSubscriptionAlertMeta(sub);

    if (banner) {
      banner.textContent = alertMeta.message;
    }

    if (countdownEl) {
      const countdown = getTrialCountdownInfo(sub);
      countdownEl.textContent = countdown ? `${countdown.badgeText} • ${countdown.detailText}` : '';
    }

    const plansSection = document.getElementById('plans-section');
    if (!plansSection) return;

    const toneColors = {
      info: { border: 'rgba(56,189,248,0.35)', bg: 'rgba(14,165,233,0.10)', badge: '#38bdf8' },
      ok: { border: 'rgba(52,211,153,0.35)', bg: 'rgba(16,185,129,0.10)', badge: '#34d399' },
      warn: { border: 'rgba(251,191,36,0.45)', bg: 'rgba(245,158,11,0.14)', badge: '#fbbf24' },
      danger: { border: 'rgba(248,113,113,0.45)', bg: 'rgba(239,68,68,0.14)', badge: '#f87171' },
      muted: { border: 'rgba(148,163,184,0.3)', bg: 'rgba(148,163,184,0.10)', badge: '#94a3b8' }
    };
    const palette = toneColors[alertMeta.tone] || toneColors.info;

    let alertBox = document.getElementById('subscription-alert-banner');
    if (!alertBox) {
      alertBox = document.createElement('div');
      alertBox.id = 'subscription-alert-banner';
      alertBox.style.marginBottom = '12px';
      const card = plansSection.querySelector('.card');
      if (card) card.prepend(alertBox);
    }

    alertBox.innerHTML = `
      <div style="border:1px solid ${palette.border};background:${palette.bg};border-radius:10px;padding:10px 12px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;font-size:0.84rem;">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span style="padding:2px 8px;border-radius:999px;font-size:0.74rem;font-weight:700;color:#0f172a;background:${palette.badge};">${escapeHtml(alertMeta.badge)}</span>
          <span>${escapeHtml(alertMeta.message)}</span>
        </div>
      </div>
    `;

    let statusCard = document.getElementById('subscription-status-card');
    if (!statusCard) {
      statusCard = document.createElement('div');
      statusCard.id = 'subscription-status-card';
      statusCard.style.marginTop = '14px';
      plansSection.querySelector('.card')?.appendChild(statusCard);
    }

    ensureCheckoutContactInputs();

    if (!sub) {
      statusCard.innerHTML = '<div style="font-size:0.78rem;color:var(--text-secondary);">LGPD: dados protegidos e usados apenas para avisos de vencimento.</div>';
      return;
    }

    const optedOut = Boolean(sub.notifications && sub.notifications.optedOut);
    const isPendingPix = sub.status === 'pending_pix_confirmation';
    const dispatchText = state.lastNotificationDispatch?.channelsSummary ? ` • ${state.lastNotificationDispatch.channelsSummary}` : '';
    const methodLabel = sub.paymentMethod === 'pix' ? 'Pix' : sub.paymentMethod === 'trial' ? 'Avaliação' : 'Cartão';

    statusCard.innerHTML = `
      <div style="border:1px solid rgba(148,163,184,0.2);border-radius:10px;padding:10px 12px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;font-size:0.8rem;">
        <span><strong>${escapeHtml(sub.planLabel)}</strong> (${methodLabel} • ${isPendingPix ? 'Aguardando confirmação' : 'Ativo'}) • ${maskPhoneForUI(sub.contact?.whatsapp)} / ${maskEmailForUI(sub.contact?.email)}${escapeHtml(dispatchText)}</span>
        <div style="display:flex;gap:10px;align-items:center;">
          ${isPendingPix ? '<button type="button" id="confirm-pix-paid-btn" class="btn-primary" style="padding:4px 10px;font-size:0.76rem;">Confirmar pagamento PIX</button>' : ''}
          ${!optedOut ? '<button type="button" id="revoke-lgpd-consent-btn" style="background:transparent;border:none;color:#fbbf24;text-decoration:underline;cursor:pointer;">Revogar avisos</button>' : ''}
          <button type="button" id="erase-local-sub-btn" style="background:transparent;border:none;color:#f87171;text-decoration:underline;cursor:pointer;">Apagar dados</button>
        </div>
      </div>
    `;

    document.getElementById('confirm-pix-paid-btn')?.addEventListener('click', async () => {
      sub.status = 'active_pending_backend_sync';
      sub.startDate = todayISO();
      const rule = PLAN_RULES[sub.planId] || PLAN_RULES.monthly;
      sub.expirationDate = addDaysISO(sub.startDate, rule.durationDays);
      sub.alertDate = addDaysISO(sub.startDate, rule.alertOnDay);
      saveState();
      const sync = await syncSubscriptionWithBackend(sub);
      if (sync.synced) {
        sub.status = 'active';
        saveState();
      }
      renderAll();
      const delivered = Boolean(sync.dispatch?.deliveredAny);
      notifyUser(
        sync.synced && delivered
          ? `Pagamento PIX confirmado para ${sub.planLabel}! (${sync.dispatch?.channelsSummary || 'entregue'})`
          : sync.synced
            ? `PIX registrado, mas sem entrega real (${sync.dispatch?.channelsSummary || 'verifique variáveis no Render'}).`
            : `PIX salvo localmente, mas falhou ao sincronizar (${sync.error || 'sem resposta'}).`,
        5000
      );
    });

    document.getElementById('revoke-lgpd-consent-btn')?.addEventListener('click', () => {
      sub.notifications = { whatsappEnabled: false, emailEnabled: false, optedOut: true, optedOutAt: new Date().toISOString() };
      recordLgpdConsent({ action: 'consent_revoked_opt_out', email: sub.contact?.email, phone: sub.contact?.whatsapp, planId: sub.planId });
      saveState();
      renderAll();
      notifyUser('Alertas desativados localmente conforme LGPD.', 3000);
    });

    document.getElementById('erase-local-sub-btn')?.addEventListener('click', () => {
      state.subscription = null;
      state.lastNotificationDispatch = null;
      state.lgpdConsentLog = [];
      saveState();
      renderAll();
      notifyUser('Dados locais da assinatura removidos.', 2500);
    });
  }function resolvePlanKey(rawKey) {
    const k = String(rawKey ?? '').trim().toLowerCase();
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

  function setCheckoutFeedback(type, text) {
    const feedback = document.getElementById('checkout-contact-feedback');
    const emailInput = document.getElementById('checkout-email');
    const phoneInput = document.getElementById('checkout-whatsapp');

    const borderColor =
      type === 'ok' ? 'rgba(52,211,153,0.65)' : type === 'error' ? 'rgba(248,113,113,0.85)' : 'rgba(148,163,184,0.35)';

    if (emailInput) emailInput.style.borderColor = type === 'ok' ? '#34d399' : type === 'error' ? '#f87171' : '';
    if (phoneInput) phoneInput.style.borderColor = type === 'ok' ? '#34d399' : type === 'error' ? '#f87171' : '';

    if (feedback) {
      feedback.style.display = 'block';
      feedback.style.borderColor = borderColor;
      feedback.style.color = type === 'ok' ? '#6ee7b7' : type === 'error' ? '#fca5a5' : '#cbd5e1';
      feedback.style.background =
        type === 'ok' ? 'rgba(16,185,129,0.12)' : type === 'error' ? 'rgba(239,68,68,0.14)' : 'rgba(15,23,42,0.5)';
      feedback.textContent = String(text ?? '');
    }
  }

  function isExampleLikeValue(val, kind) {
    const s = String(val ?? '').trim().toLowerCase();
    if (!s) return false;
    if (EXAMPLE_EMAILS.has(s)) return true;
    if (s.startsWith('ex.:') || s.startsWith('exemplo') || s.includes('seu@') || s.includes('voce@dominio') || s.includes('@exemplo')) {
      return true;
    }
    if (kind === 'phone') {
      const digits = s.replace(/\D/g, '');
      return /^9{6,}$/.test(digits) || digits === '123456789' || digits === '11999999999';
    }
    return false;
  }

  function resolveCheckoutContact({ markValidated = false } = {}) {
    const session = getSessionUser() || {};
    const emailInput = document.getElementById('checkout-email') || document.getElementById('reg-email');
    const phoneInput = document.getElementById('checkout-whatsapp') || document.getElementById('reg-phone');

    const rawEmail = emailInput ? emailInput.value : session.email ?? state.subscription?.contact?.email ?? '';
    const rawPhone = phoneInput ? phoneInput.value : session.phone ?? state.subscription?.contact?.whatsapp ?? '';

    const cleanEmail = isExampleLikeValue(rawEmail, 'email') ? '' : String(rawEmail ?? '').trim().toLowerCase();
    const cleanPhone = isExampleLikeValue(rawPhone, 'phone') ? '' : normalizePhoneBR(rawPhone);

    const emailOk = isValidEmail(cleanEmail);
    const phoneOk = isValidPhoneBR(cleanPhone);

    if (!emailOk && !phoneOk) {
      checkoutContactValidated = false;
      const msg = 'E-mail inválido e WhatsApp inválido. Digite um e-mail válido e DDD + número (10 ou 11 dígitos).';
      setCheckoutFeedback('error', msg);
      return { ok: false, error: msg };
    }
    if (!emailOk) {
      checkoutContactValidated = false;
      const msg = 'E-mail inválido. Verifique o formato (ex.: voce@dominio.com).';
      setCheckoutFeedback('error', msg);
      emailInput?.focus();
      return { ok: false, error: msg };
    }
    if (!phoneOk) {
      checkoutContactValidated = false;
      const msg = 'WhatsApp inválido. Informe DDD + número com 10 ou 11 dígitos (ex.: (11) 91234-5678).';
      setCheckoutFeedback('error', msg);
      phoneInput?.focus();
      return { ok: false, error: msg };
    }

    if (markValidated) checkoutContactValidated = true;
    setCheckoutFeedback('ok', `Contato validado: ${maskEmailForUI(cleanEmail)} • ${maskPhoneForUI(cleanPhone)}. Pronto para ativar no checkout.`);
    return { ok: true, email: cleanEmail, phone: cleanPhone };
  }

  function attachGhostPlaceholder(input, ghostText, kind = 'text') {
    if (!input || !input.parentElement || input.dataset.ghostBound === '1') return;
    input.dataset.ghostBound = '1';

    const parent = input.parentElement;
    parent.style.position = 'relative';

    const ghost = document.createElement('span');
    ghost.className = 'mf-ghost-example';
    ghost.setAttribute('data-ghost-for', input.id || kind);
    ghost.textContent = String(ghostText ?? '');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.cssText = [
      'position:absolute',
      'left:12px',
      'top:50%',
      'transform:translateY(-50%)',
      'color:rgba(148,163,184,0.48)',
      'font-size:0.88rem',
      'pointer-events:none',
      'user-select:none',
      'white-space:nowrap',
      'transition:opacity 0.05s ease',
      'z-index:2'
    ].join(';');
    parent.appendChild(ghost);

    if (isExampleLikeValue(input.value, kind)) {
      input.value = '';
      input.defaultValue = '';
    }
    input.removeAttribute('placeholder');

    const hideGhost = () => {
      ghost.style.opacity = '0';
      ghost.style.display = 'none';
    };

    const syncGhost = () => {
      const val = String(input.value ?? '');
      if (isExampleLikeValue(val, kind) && !input.dataset.userTyped) {
        input.value = '';
        input.defaultValue = '';
      }
      const hasVal = String(input.value ?? '').trim().length > 0;
      ghost.style.display = hasVal ? 'none' : 'inline';
      ghost.style.opacity = hasVal ? '0' : '1';
    };

    syncGhost();

    const clearExampleOnEntry = () => {
      if (isExampleLikeValue(input.value, kind) && !input.dataset.userTyped) {
        input.value = '';
        input.defaultValue = '';
      }
      hideGhost();
    };

    input.addEventListener('pointerdown', clearExampleOnEntry);
    input.addEventListener('focus', clearExampleOnEntry);
    input.addEventListener('beforeinput', () => {
      input.dataset.userTyped = '1';
      clearExampleOnEntry();
    });
    input.addEventListener('keydown', (e) => {
      const key = String(e.key ?? '');
      if (key.length === 1 || key === 'Backspace' || key === 'Delete') {
        input.dataset.userTyped = '1';
        clearExampleOnEntry();
      }
    });
    input.addEventListener('input', () => {
      input.dataset.userTyped = '1';
      const val = String(input.value ?? '');
      if (val.length > 0) {
        hideGhost();
      } else {
        delete input.dataset.userTyped;
        syncGhost();
      }
    });
    input.addEventListener('change', () => {
      if (String(input.value ?? '').trim().length > 0) {
        input.dataset.userTyped = '1';
        hideGhost();
      }
    });
    input.addEventListener('animationstart', (e) => {
      if (e.animationName && String(e.animationName).includes('autofill')) {
        input.dataset.userTyped = '1';
        hideGhost();
      }
    });
    input.addEventListener('blur', syncGhost);

    if (kind === 'email') {
      let checks = 0;
      const autofillGuard = setInterval(() => {
        checks += 1;
        if (isExampleLikeValue(input.value, kind) && !input.dataset.userTyped) {
          input.value = '';
          input.defaultValue = '';
        }
        if (document.activeElement === input || input.dataset.userTyped === '1') {
          hideGhost();
        } else {
          syncGhost();
        }
        if (checks >= 12) clearInterval(autofillGuard);
      }, 250);
    }
  }

  function ensureCheckoutContactInputs() {
    const plansSection = document.getElementById('plans-section');
    if (!plansSection || document.getElementById('checkout-contact-box')) return;

    const card = plansSection.querySelector('.card');
    if (!card) return;

    const session = getSessionUser() || {};
    const rawInitialEmail = session.email ?? state.subscription?.contact?.email ?? '';
    const rawInitialPhone = session.phone ?? state.subscription?.contact?.whatsapp ?? '';
    const initialEmail = isExampleLikeValue(rawInitialEmail, 'email') ? '' : String(rawInitialEmail ?? '');
    const initialPhoneFormatted = isExampleLikeValue(rawInitialPhone, 'phone') ? '' : formatPhoneBRInput(rawInitialPhone);

    const box = document.createElement('div');
    box.id = 'checkout-contact-box';
    box.style.cssText =
      'border:1px solid rgba(56,189,248,0.45);background:linear-gradient(135deg,rgba(14,165,233,0.12),rgba(15,23,42,0.75));border-radius:12px;padding:14px;margin:14px 0;box-shadow:0 0 0 1px rgba(56,189,248,0.12);';
    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
        <div>
          <strong style="font-size:0.95rem;color:#f8fafc;">Confirmação de Contato para Avisos e Assinatura</strong>
          <div style="font-size:0.78rem;color:#cbd5e1;">Obrigatório para alertas de vencimento, recibo e LGPD.</div>
        </div>
        <span style="font-size:0.72rem;font-weight:700;padding:3px 9px;border-radius:999px;background:#38bdf8;color:#0f172a;">Etapa obrigatória</span>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;">
        <div class="form-group" style="margin:0;">
          <label for="checkout-email" style="font-weight:700;color:#e2e8f0;">E-mail para avisos *</label>
          <div style="position:relative;border-radius:8px;border:1px solid rgba(148,163,184,0.35);background:rgba(2,6,23,0.55);overflow:hidden;">
            <input id="checkout-email" name="mf_contact_email" type="email" autocomplete="off" data-lpignore="true" data-form-type="other" value="${escapeHtml(initialEmail)}" style="position:relative;z-index:1;width:100%;border:none;background:transparent;padding:9px 12px;color:#f8fafc;outline:none;" />
          </div>
        </div>
        <div class="form-group" style="margin:0;">
          <label for="checkout-whatsapp" style="font-weight:700;color:#e2e8f0;">WhatsApp (DDD + número) *</label>
          <div style="display:flex;align-items:center;border-radius:8px;border:1px solid rgba(148,163,184,0.35);background:rgba(2,6,23,0.55);overflow:hidden;">
            <span style="padding:9px 10px;font-size:0.84rem;font-weight:700;color:#93c5fd;background:rgba(56,189,248,0.12);border-right:1px solid rgba(148,163,184,0.25);user-select:none;">(DDD)</span>
            <div style="position:relative;flex:1;display:flex;align-items:center;">
              <input id="checkout-whatsapp" name="mf_contact_phone" type="tel" inputmode="numeric" autocomplete="off" data-lpignore="true" data-form-type="other" value="${escapeHtml(initialPhoneFormatted)}" style="position:relative;z-index:1;width:100%;border:none;background:transparent;padding:9px 12px;color:#f8fafc;outline:none;" />
            </div>
          </div>
        </div>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:12px;">
        <div id="checkout-contact-feedback" style="display:none;flex:1;min-width:220px;border:1px solid rgba(148,163,184,0.35);border-radius:8px;padding:8px 10px;font-size:0.8rem;font-weight:600;"></div>
        <button type="button" id="validate-checkout-contact-btn" class="btn-primary" style="padding:8px 14px;font-size:0.82rem;white-space:nowrap;">Validar contato</button>
      </div>
    `;

    const statusCard = document.getElementById('subscription-status-card');
    if (statusCard) card.insertBefore(box, statusCard);
    else card.appendChild(box);

    const emailInput = document.getElementById('checkout-email');
    const phoneInput = document.getElementById('checkout-whatsapp');

    attachGhostPlaceholder(emailInput, 'ex.: voce@dominio.com', 'email');
    attachGhostPlaceholder(phoneInput, 'ex.: 12345-6789', 'phone');

    attachGhostPlaceholder(document.getElementById('reg-email'), 'ex.: voce@dominio.com', 'email');
    attachGhostPlaceholder(document.getElementById('reg-phone'), 'ex.: (DDD) 12345-6789', 'phone');

    emailInput?.addEventListener('input', () => {
      checkoutContactValidated = false;
      resolveCheckoutContact({ markValidated: false });
    });

    phoneInput?.addEventListener('input', (e) => {
      const target = e.target;
      if (!target) return;
      const formatted = formatPhoneBRInput(target.value);
      if (target.value !== formatted) target.value = formatted;
      checkoutContactValidated = false;
      resolveCheckoutContact({ markValidated: false });
    });

    document.getElementById('validate-checkout-contact-btn')?.addEventListener('click', () => {
      const res = resolveCheckoutContact({ markValidated: true });
      if (!res.ok) {
        notifyUser(res.error, 3500);
        return;
      }
      const curSession = getSessionUser() || {};
      setSessionUser({ ...curSession, email: res.email, phone: res.phone });
      notifyUser('Contato validado! Agora clique em Ativar 7 Dias Grátis ou confirme o pagamento.', 3500);
    });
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

  function buildSubscriptionRecord({ planKey, email, phone, paymentMethod, consentAccepted, status }) {
    const rule = PLAN_RULES[planKey] || PLAN_RULES.monthly;
    const startDate = todayISO();
    const expirationDate = addDaysISO(startDate, rule.durationDays);
    const alertDate = addDaysISO(startDate, rule.alertOnDay);
    const cleanEmail = String(email ?? '').trim().toLowerCase();
    const cleanPhone = normalizePhoneBR(phone);
    const method = paymentMethod === 'pix' ? 'pix' : paymentMethod === 'trial' ? 'trial' : 'card';

    return {
      subscriptionId: `sub_${Date.now()}`,
      planId: rule.id,
      planLabel: rule.label,
      priceBRL: rule.priceBRL,
      paymentMethod: method,
      status: status || 'active_pending_backend_sync',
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
    const session = getSessionUser() || {};
    const expiresIso = new Date(`${record.expirationDate}T23:59:59.000Z`).toISOString();

    try {
      const res = await fetch(SUBSCRIPTION_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: session.name || record.contact.email.split('@')[0],
          subscriptionId: record.subscriptionId,
          planId: record.planId,
          planName: record.planLabel,
          priceBRL: record.priceBRL,
          mode: isTrial ? 'trial' : 'upgrade',
          isTrial,
          paymentMethod: record.paymentMethod,
          status: record.status,
          startDate: record.startDate,
          alertDate: record.alertDate,
          expirationDate: record.expirationDate,
          expiresAt: expiresIso,
          email: record.contact.email,
          phone: record.contact.whatsapp,
          whatsapp: record.contact.whatsapp,
          whatsappConsent: Boolean(record.lgpd && record.lgpd.consentGiven),
          lgpd: record.lgpd
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.dispatch) {
        state.lastNotificationDispatch = data.dispatch;
        saveState();
      }
      return { synced: res.ok, status: res.status, dispatch: data?.dispatch || null, error: data?.error || null };
    } catch (err) {
      return { synced: false, status: 0, dispatch: null, error: err?.message || 'Falha de rede' };
    }
  }

  function getSubscriptionAlertMeta(sub) {
    if (!sub) {
      return {
        tone: 'info',
        badge: 'Disponível',
        message: 'Período gratuito de 7 dias disponível para ativação.'
      };
    }

    if (sub.status === 'pending_pix_confirmation') {
      return {
        tone: 'warn',
        badge: 'PIX pendente',
        message: `Chave PIX copiada para ${sub.planLabel}. Aguardando confirmação do pagamento para ativar.`
      };
    }

    const optedOut = Boolean(sub.notifications && sub.notifications.optedOut);
    const today = todayISO();
    const daysToExp = diffDaysISO(today, sub.expirationDate);
    const daysToAlert = diffDaysISO(today, sub.alertDate);

    if (daysToExp < 0) {
      return {
        tone: 'danger',
        badge: 'Vencido',
        message: `${sub.planLabel} venceu em ${formatDateBR(sub.expirationDate)}. Renove ou faça upgrade para continuar.`
      };
    }

    if (optedOut) {
      return {
        tone: 'muted',
        badge: 'Avisos pausados',
        message: `${sub.planLabel} • Vence em ${formatDateBR(sub.expirationDate)} (${Math.max(0, daysToExp)}d) • Avisos LGPD revogados.`
      };
    }

    if (daysToAlert <= 0) {
      return {
        tone: 'warn',
        badge: 'Alerta de vencimento',
        message: `Atenção: seu ${sub.planLabel} vence em ${daysToExp} dia(s) (${formatDateBR(sub.expirationDate)}).`
      };
    }

    return {
      tone: 'ok',
      badge: 'Ativo',
      message: `${sub.planLabel} ativo • Vencimento em ${formatDateBR(sub.expirationDate)} • Alerta em ${formatDateBR(sub.alertDate)}.`
    };
  }

  function renderSubscriptionsSection() {
    const banner = document.getElementById('trial-status-text');
    const countdownEl = document.getElementById('plans-trial-countdown');
    const sub = state.subscription;
    const alertMeta = getSubscriptionAlertMeta(sub);

    if (banner) {
      banner.textContent = alertMeta.message;
    }

    if (countdownEl) {
      const countdown = getTrialCountdownInfo(sub);
      countdownEl.textContent = countdown ? `${countdown.badgeText} • ${countdown.detailText}` : '';
    }

    const plansSection = document.getElementById('plans-section');
    if (!plansSection) return;

    const toneColors = {
      info: { border: 'rgba(56,189,248,0.35)', bg: 'rgba(14,165,233,0.10)', badge: '#38bdf8' },
      ok: { border: 'rgba(52,211,153,0.35)', bg: 'rgba(16,185,129,0.10)', badge: '#34d399' },
      warn: { border: 'rgba(251,191,36,0.45)', bg: 'rgba(245,158,11,0.14)', badge: '#fbbf24' },
      danger: { border: 'rgba(248,113,113,0.45)', bg: 'rgba(239,68,68,0.14)', badge: '#f87171' },
      muted: { border: 'rgba(148,163,184,0.3)', bg: 'rgba(148,163,184,0.10)', badge: '#94a3b8' }
    };
    const palette = toneColors[alertMeta.tone] || toneColors.info;

    let alertBox = document.getElementById('subscription-alert-banner');
    if (!alertBox) {
      alertBox = document.createElement('div');
      alertBox.id = 'subscription-alert-banner';
      alertBox.style.marginBottom = '12px';
      const card = plansSection.querySelector('.card');
      if (card) card.prepend(alertBox);
    }

    alertBox.innerHTML = `
      <div style="border:1px solid ${palette.border};background:${palette.bg};border-radius:10px;padding:10px 12px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;font-size:0.84rem;">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span style="padding:2px 8px;border-radius:999px;font-size:0.74rem;font-weight:700;color:#0f172a;background:${palette.badge};">${escapeHtml(alertMeta.badge)}</span>
          <span>${escapeHtml(alertMeta.message)}</span>
        </div>
      </div>
    `;

    let statusCard = document.getElementById('subscription-status-card');
    if (!statusCard) {
      statusCard = document.createElement('div');
      statusCard.id = 'subscription-status-card';
      statusCard.style.marginTop = '14px';
      plansSection.querySelector('.card')?.appendChild(statusCard);
    }

    ensureCheckoutContactInputs();

    if (!sub) {
      statusCard.innerHTML = '<div style="font-size:0.78rem;color:var(--text-secondary);">LGPD: dados protegidos e usados apenas para avisos de vencimento.</div>';
      return;
    }

    const optedOut = Boolean(sub.notifications && sub.notifications.optedOut);
    const isPendingPix = sub.status === 'pending_pix_confirmation';
    const dispatchText = state.lastNotificationDispatch?.channelsSummary ? ` • ${state.lastNotificationDispatch.channelsSummary}` : '';
    const methodLabel = sub.paymentMethod === 'pix' ? 'Pix' : sub.paymentMethod === 'trial' ? 'Avaliação' : 'Cartão';

    statusCard.innerHTML = `
      <div style="border:1px solid rgba(148,163,184,0.2);border-radius:10px;padding:10px 12px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;font-size:0.8rem;">
        <span><strong>${escapeHtml(sub.planLabel)}</strong> (${methodLabel} • ${isPendingPix ? 'Aguardando confirmação' : 'Ativo'}) • ${maskPhoneForUI(sub.contact?.whatsapp)} / ${maskEmailForUI(sub.contact?.email)}${escapeHtml(dispatchText)}</span>
        <div style="display:flex;gap:10px;align-items:center;">
          ${isPendingPix ? '<button type="button" id="confirm-pix-paid-btn" class="btn-primary" style="padding:4px 10px;font-size:0.76rem;">Confirmar pagamento PIX</button>' : ''}
          ${!optedOut ? '<button type="button" id="revoke-lgpd-consent-btn" style="background:transparent;border:none;color:#fbbf24;text-decoration:underline;cursor:pointer;">Revogar avisos</button>' : ''}
          <button type="button" id="erase-local-sub-btn" style="background:transparent;border:none;color:#f87171;text-decoration:underline;cursor:pointer;">Apagar dados</button>
        </div>
      </div>
    `;

    document.getElementById('confirm-pix-paid-btn')?.addEventListener('click', async () => {
      sub.status = 'active_pending_backend_sync';
      sub.startDate = todayISO();
      const rule = PLAN_RULES[sub.planId] || PLAN_RULES.monthly;
      sub.expirationDate = addDaysISO(sub.startDate, rule.durationDays);
      sub.alertDate = addDaysISO(sub.startDate, rule.alertOnDay);
      saveState();
      const sync = await syncSubscriptionWithBackend(sub);
      if (sync.synced) {
        sub.status = 'active';
        saveState();
      }
      renderAll();
      const delivered = Boolean(sync.dispatch?.deliveredAny);
      notifyUser(
        sync.synced && delivered
          ? `Pagamento PIX confirmado para ${sub.planLabel}! (${sync.dispatch?.channelsSummary || 'entregue'})`
          : sync.synced
            ? `PIX registrado, mas sem entrega real (${sync.dispatch?.channelsSummary || 'verifique variáveis no Render'}).`
            : `PIX salvo localmente, mas falhou ao sincronizar (${sync.error || 'sem resposta'}).`,
        5000
      );
    });

    document.getElementById('revoke-lgpd-consent-btn')?.addEventListener('click', () => {
      sub.notifications = { whatsappEnabled: false, emailEnabled: false, optedOut: true, optedOutAt: new Date().toISOString() };
      recordLgpdConsent({ action: 'consent_revoked_opt_out', email: sub.contact?.email, phone: sub.contact?.whatsapp, planId: sub.planId });
      saveState();
      renderAll();
      notifyUser('Alertas desativados localmente conforme LGPD.', 3000);
    });

    document.getElementById('erase-local-sub-btn')?.addEventListener('click', () => {
      state.subscription = null;
      state.lastNotificationDispatch = null;
      state.lgpdConsentLog = [];
      saveState();
      renderAll();
      notifyUser('Dados locais da assinatura removidos.', 2500);
    });
  }

  async function fetchAdminDashboard() {
    const statusEl = document.getElementById('admin-auth-status');
    const subsTbody = document.getElementById('admin-subscriptions-tbody');
    const auditTbody = document.getElementById('admin-audit-tbody');
    const key = getAdminApiKey();

    if (!key) {
      if (statusEl) statusEl.textContent = 'Informe a chave ADMIN_API_KEY e clique em Autenticar.';
      if (subsTbody) subsTbody.innerHTML = '';
      if (auditTbody) auditTbody.innerHTML = '';
      return;
    }

    try {
      const res = await fetch('/api/subscriptions', {
        headers: { 'x-api-key': key }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (statusEl) statusEl.textContent = `${data?.error || 'Falha de autenticação no Admin.'} (HTTP ${res.status})`;
        return;
      }

      const s = data.summary || {};
      const setTxt = (id, txt) => {
        const el = document.getElementById(id);
        if (el) el.textContent = txt;
      };

      setTxt('admin-mrr', formatBRL(s.mrrEstimated));
      setTxt('admin-arr', formatBRL(s.arrEstimated));
      setTxt('admin-active', String(s.activeCount ?? 0));
      setTxt('admin-mix', `${s.monthlySubscribers ?? 0} / ${s.annualSubscribers ?? 0}`);
      setTxt('admin-trials', String(s.trialCount ?? 0));
      setTxt('admin-flow', `${s.joinsCount ?? 0} / ${s.exitsCount ?? 0}`);

      if (statusEl) {
        statusEl.textContent = `Autenticado • ${data.count ?? 0} registro(s) • PIX pendente: ${s.pendingPixCount ?? 0} • Pausados: ${s.optedOutCount ?? 0}`;
      }

      const subs = Array.isArray(data.subscriptions) ? data.subscriptions : [];
      if (subsTbody) {
        subsTbody.innerHTML = subs.length
          ? subs
              .map((r) => `
                <tr>
                  <td>${escapeHtml(r.name || '-')} <br><small style="color:var(--text-secondary);">${escapeHtml(maskEmailForUI(r.email))}</small></td>
                  <td>${escapeHtml(r.planName || '-')}</td>
                  <td>${escapeHtml(r.status || '-')}</td>
                  <td>${escapeHtml(formatDateBR(r.expiresAt))}</td>
                  <td style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button type="button" class="btn-secondary admin-sub-activate" data-id="${escapeHtml(r.id)}" style="padding:4px 8px;font-size:0.75rem;">Ativar</button>
                    <button type="button" class="btn-secondary admin-sub-pause" data-id="${escapeHtml(r.id)}" style="padding:4px 8px;font-size:0.75rem;">Pausar</button>
                    <button type="button" class="admin-sub-delete" data-id="${escapeHtml(r.id)}" style="background:transparent;border:1px solid rgba(248,113,113,0.4);color:#f87171;padding:4px 8px;border-radius:6px;font-size:0.75rem;cursor:pointer;">Excluir</button>
                  </td>
                </tr>
              `)
              .join('')
          : '<tr><td colspan="5" style="color:var(--text-secondary);">Nenhum assinante registrado.</td></tr>';

        subsTbody.querySelectorAll('.admin-sub-activate').forEach((btn) => {
          btn.addEventListener('click', () => updateAdminSubscriptionStatus(btn.dataset.id, 'active'));
        });
        subsTbody.querySelectorAll('.admin-sub-pause').forEach((btn) => {
          btn.addEventListener('click', () => updateAdminSubscriptionStatus(btn.dataset.id, 'opted_out'));
        });
        subsTbody.querySelectorAll('.admin-sub-delete').forEach((btn) => {
          btn.addEventListener('click', () => deleteAdminSubscription(btn.dataset.id));
        });
      }

      const audit = Array.isArray(data.audit) ? data.audit : [];
      if (auditTbody) {
        auditTbody.innerHTML = audit.length
          ? audit
              .slice(0, 30)
              .map((ev) => `
                <tr>
                  <td>${escapeHtml(formatDateTimeBR(ev.timestamp))}</td>
                  <td>${escapeHtml(ev.type)}</td>
                  <td>${escapeHtml(maskEmailForUI(ev.email))}</td>
                  <td>${escapeHtml(ev.planName || '-')}</td>
                  <td>${escapeHtml(ev.note || '-')}</td>
                </tr>
              `)
              .join('')
          : '<tr><td colspan="5" style="color:var(--text-secondary);">Sem movimentação registrada.</td></tr>';
      }
    } catch (err) {
      if (statusEl) statusEl.textContent = `Erro de rede ao consultar o painel Admin (${err?.message || 'falha desconhecida'}).`;
    }
  }

  async function updateAdminSubscriptionStatus(id, status) {
    const key = getAdminApiKey();
    if (!key || !id) return;
    const res = await fetch(`/api/admin/subscriptions/${encodeURIComponent(id)}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': key },
      body: JSON.stringify({ status })
    });
    if (res.ok) {
      notifyUser('Status do assinante atualizado.', 2500);
      fetchAdminDashboard();
    } else {
      notifyUser(`Falha ao atualizar status (HTTP ${res.status}).`, 3000);
    }
  }

  async function deleteAdminSubscription(id) {
    const key = getAdminApiKey();
    if (!key || !id) return;
    const res = await fetch(`/api/admin/subscriptions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'x-api-key': key }
    });
    if (res.ok) {
      notifyUser('Assinante removido.', 2500);
      fetchAdminDashboard();
    } else {
      notifyUser(`Falha ao remover assinante (HTTP ${res.status}).`, 3000);
    }
  }

  async function activatePlanFlow(planKey, paymentMethod, options = {}) {
    const contact = resolveCheckoutContact({ markValidated: true });
    if (!contact.ok) {
      notifyUser(contact.error, 4000);
      return;
    }

    const { email, phone } = contact;
    const isPendingPix = paymentMethod === 'pix' && options.pendingConfirmation === true;

    const record = buildSubscriptionRecord({
      planKey: resolvePlanKey(planKey),
      email,
      phone,
      paymentMethod,
      consentAccepted: true,
      status: isPendingPix ? 'pending_pix_confirmation' : 'active_pending_backend_sync'
    });

    state.subscription = record;
    recordLgpdConsent({
      action: isPendingPix ? 'pix_copied_pending_confirmation' : 'consent_granted_at_checkout',
      email,
      phone,
      planId: record.planId
    });
    saveState();

    const sync = await syncSubscriptionWithBackend(record);
    if (sync.synced && !isPendingPix) {
      record.status = 'active';
      saveState();
    }

    renderAll();
    const summary = sync.dispatch?.channelsSummary ? ` (${sync.dispatch.channelsSummary})` : '';
    const delivered = Boolean(sync.dispatch?.deliveredAny);
    if (isPendingPix) {
      notifyUser(`Chave PIX copiada para ${record.planLabel}. Confirme o pagamento para ativar.`, 4500);
    } else if (sync.synced && delivered) {
      notifyUser(`${record.planLabel} ativado! Alerta em ${formatDateBR(record.alertDate)}${summary}.`, 5000);
    } else if (sync.synced) {
      notifyUser(`${record.planLabel} ativado, mas sem disparo real${summary}. Configure as chaves no Render.`, 6000);
    } else {
      notifyUser(`Ativado localmente, mas falhou ao chamar o servidor (${sync.error || `HTTP ${sync.status}`}).`, 5000);
    }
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

  function normalizeVoiceNumberWords(raw) {
    let txt = String(raw ?? '').toLowerCase();
    const units = {
      zero: 0, um: 1, uma: 1, dois: 2, duas: 2, três: 3, tres: 3,
      quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9,
      dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14,
      quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19
    };
    const tens = {
      vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50,
      sessenta: 60, setenta: 70, oitenta: 80, noventa: 90
    };
    const hundreds = {
      cem: 100, cento: 100, duzentos: 200, duzentas: 200,
      trezentos: 300, trezentas: 300, quatrocentos: 400, quatrocentas: 400,
      quinhentos: 500, quinhentas: 500, seiscentos: 600, seiscentas: 600,
      setecentos: 700, setecentas: 700, oitocentos: 800, oitocentas: 800,
      novecentos: 900, novecentas: 900
    };

    txt = txt
      .replace(/\brs\b|\breais?\b|\breal\b/gi, ' ')
      .replace(/\bcentavos?\b/gi, ' ')
      .replace(/\bvírgula\b|\bvirgula\b/gi, ',')
      .replace(/\be\s+meio\b/gi, ',50')
      .replace(/\bmeia\b/gi, ',50');

    txt = txt.replace(
      /\b(?:(um|uma|dois|duas|três|tres|quatro|cinco|seis|sete|oito|nove|\d+)\s+)?mil\b/gi,
      (_, mult) => {
        const m = mult ? (units[String(mult).toLowerCase()] ?? parseInt(mult, 10)) : 1;
        return String((Number.isFinite(m) ? m : 1) * 1000);
      }
    );

    const tokens = Object.keys({ ...hundreds, ...tens, ...units }).join('|');
    const combo = new RegExp(`\\b(?:${tokens})(?:\\s+(?:e\\s+)?(?:${tokens}))*\\b`, 'gi');
    txt = txt.replace(combo, (match) => {
      const parts = String(match ?? '').toLowerCase().split(/\s+/).filter((p) => p && p !== 'e');
      let total = 0;
      let hasAny = false;
      for (const p of parts) {
        if (hundreds[p] !== undefined) { total += hundreds[p]; hasAny = true; }
        else if (tens[p] !== undefined) { total += tens[p]; hasAny = true; }
        else if (units[p] !== undefined) { total += units[p]; hasAny = true; }
      }
      return hasAny ? String(total) : match;
    });
    return txt;
  }

  function detectCategoryFromText(text, type) {
    const t = String(text ?? '').toLowerCase();
    if (/\b(mercado|supermercado|feira|padaria|açougue|acougue|hortifruti|alimenta)\b/.test(t)) return 'Alimentação';
    if (/\b(aluguel|condomínio|condominio|luz|energia|água|agua|internet|gás|gas|moradia)\b/.test(t)) return 'Moradia';
    if (/\b(uber|99|gasolina|combustível|combustivel|ônibus|onibus|metrô|metro|veículo|veiculo|carro)\b/.test(t)) return 'Veículo';
    if (/\b(farmácia|farmacia|médico|medico|consulta|exame|remédio|remedio|saúde|saude)\b/.test(t)) return 'Saúde';
    if (type === 'income' || /\b(salário|salario|receita|freela)\b/.test(t)) return 'Salário';
    if (type === 'investment' || /\b(investi|tesouro|cdb|ação|acao|fii|cripto)\b/.test(t)) return 'Investimentos';
    return 'Outros';
  }

  function detectInstallmentsFromText(text) {
    const match = String(text ?? '').match(/\b(\d{1,2})\s*(?:x|×|vezes|parcelas?)\b/i);
    if (!match) return 1;
    const n = parseInt(match[1], 10);
    return n >= 2 && n <= 60 ? n : 1;
  }

  function parseVoiceTransaction(rawTranscript) {
    const original = String(rawTranscript ?? '').trim();
    if (!original) return null;

    const normalized = normalizeVoiceNumberWords(original);
    const type = /\b(recebi|salário|salario|entrada|ganhei|freela|pix\s+recebido|venda)\b/i.test(normalized)
      ? 'income'
      : /\b(investi|investimento|tesouro|cdb|ação|acao|ações|acoes|fii|cripto)\b/i.test(normalized)
        ? 'investment'
        : 'expense';

    const totalInstallments = detectInstallmentsFromText(normalized);
    const withoutInst = normalized.replace(/\b(?:em|de|parcelado\s+em|até)?\s*\d{1,2}\s*(?:x|vezes|parcelas?)\b/gi, ' ');
    const matches = [...withoutInst.matchAll(/(?:r\$\s*)?(\d{1,3}(?:[.\s]\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?)/gi)];

    let amount = 0;
    for (const m of matches) {
      const candidate = sanitizeReceiptAmount(parseCurrencyInput(m[1]));
      if (candidate !== null && candidate > amount) amount = candidate;
    }
    if (!amount) return null;

    const category = detectCategoryFromText(normalized, type);
    const description =
      original
        .replace(/\b(gastei|paguei|comprei|recebi|ganhei|investi|no\s+crédito|no\s+debito|no\s+débito|no\s+pix|em\s+\d+\s*(?:x|vezes|parcelas?))\b/gi, ' ')
        .replace(/\b(?:r\$\s*)?\d+(?:[.,]\d{1,2})?\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60) || (type === 'income' ? 'Entrada por Voz' : 'Lançamento por Voz');

    return { description, amount, type, category, totalInstallments };
  }

  function extractPaidValueFromReceiptText(text) {
    if (!text) return null;
    const lines = String(text ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const ignoreTerms = ['CHAVE DE ACESSO', 'PROTOCOLO', 'CNPJ', 'CPF', 'NSU', 'NFC-E', 'NF-E', 'SERIE', 'SÉRIE', 'HTTP', 'WWW.'];
    const priorityTerms = ['VALOR PAGO', 'VALOR TOTAL', 'TOTAL A PAGAR', 'TOTAL GERAL', 'TOTAL', 'VALOR DO PIX', 'PIX'];

    const extractNums = (line) => {
      const upper = String(line ?? '').toUpperCase();
      if (ignoreTerms.some((t) => upper.includes(t))) return [];
      const clean = line
        .replace(/\b\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}\b/g, ' ')
        .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, ' ')
        .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, ' ')
        .replace(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, ' ');
      const out = [];
      for (const m of clean.matchAll(/R\$\s*(\d{1,3}(?:[.\s]\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?)|(\d{1,3}(?:[.\s]\d{3})+,\d{1,2}|\d+,\d{1,2})\b/gi)) {
        const val = sanitizeReceiptAmount(parseCurrencyInput((m[1] || m[2] || '').replace(/\s+/g, '')));
        if (val !== null) out.push({ val, hasRS: /R\$/i.test(m[0]) });
      }
      return out;
    };

    for (let i = 0; i < lines.length; i++) {
      const upper = lines[i].toUpperCase();
      if (priorityTerms.some((t) => upper.includes(t))) {
        const same = extractNums(lines[i]);
        if (same.length) return same[same.length - 1].val;
        const next = lines[i + 1] ? extractNums(lines[i + 1]) : [];
        if (next.length) return next[next.length - 1].val;
      }
    }

    let best = null;
    for (const line of lines) {
      for (const n of extractNums(line)) {
        if (!best || (n.hasRS && !best.hasRS) || (n.hasRS === best.hasRS && n.val > best.val)) {
          best = n;
        }
      }
    }
    return best ? best.val : null;
  }

  function addTransaction(tx) {
    const amount = sanitizeReceiptAmount(tx.amount);
    if (!amount) return false;

    const totalInstallments = Math.max(1, Math.min(60, parseInt(tx.totalInstallments, 10) || 1));
    const baseDate = String(tx.date || todayISO()).slice(0, 10);
    const groupId = totalInstallments > 1 ? `inst_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` : null;
    const installmentAmount = Number((amount / totalInstallments).toFixed(2));

    for (let i = 1; i <= totalInstallments; i++) {
      const isLast = i === totalInstallments;
      const computedAmount = isLast
        ? Number((amount - installmentAmount * (totalInstallments - 1)).toFixed(2))
        : installmentAmount;

      state.transactions.push({
        id: `tx_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
        description: String(tx.description || 'Lançamento').trim(),
        amount: computedAmount,
        date: totalInstallments > 1 ? addMonthsISO(baseDate, i - 1) : baseDate,
        type: ['income', 'expense', 'investment'].includes(tx.type) ? tx.type : 'expense',
        category: String(tx.category || 'Outros').trim(),
        totalInstallments,
        installmentNumber: totalInstallments > 1 ? i : 1,
        installmentGroupId: groupId,
        isPaid: false
      });
    }

    saveState();
    renderAll();
    return true;
  }

  function switchSection(sectionId) {
    document.querySelectorAll('.app-section').forEach((sec) => {
      sec.style.display = sec.id === sectionId ? 'flex' : 'none';
    });
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.section === sectionId);
    });
    if (sectionId === 'plans-section') {
      renderSubscriptionsSection();
    } else if (sectionId === 'admin-section') {
      const keyInput = document.getElementById('admin-key-input');
      if (keyInput && !keyInput.value) keyInput.value = getAdminApiKey();
      fetchAdminDashboard();
    }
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

  function bindEvents() {
    document.querySelectorAll('.nav-item[data-section]').forEach((btn) => {
      btn.addEventListener('click', () => switchSection(btn.dataset.section));
    });

    document.querySelectorAll('.revenue-period-btn[data-period]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.revenuePeriod = btn.dataset.period || 'all';
        saveState();
        renderDashboard();
      });
    });

    document.getElementById('home-sub-action-btn')?.addEventListener('click', () => {
      switchSection('plans-section');
    });

    document.getElementById('toggle-balance-btn')?.addEventListener('click', () => {
      state.hideBalance = !state.hideBalance;
      saveState();
      renderAll();
    });

    document.getElementById('admin-save-key-btn')?.addEventListener('click', () => {
      const key = document.getElementById('admin-key-input')?.value || '';
      setAdminApiKey(key);
      fetchAdminDashboard();
    });

    document.getElementById('admin-clear-key-btn')?.addEventListener('click', () => {
      setAdminApiKey('');
      const inp = document.getElementById('admin-key-input');
      if (inp) inp.value = '';
      fetchAdminDashboard();
    });

    document.getElementById('admin-refresh-btn')?.addEventListener('click', () => {
      fetchAdminDashboard();
    });

    document.getElementById('admin-check-alerts-btn')?.addEventListener('click', async () => {
      const key = getAdminApiKey();
      if (!key) {
        notifyUser('Autentique com ADMIN_API_KEY primeiro.', 3000);
        return;
      }
      const res = await fetch('/api/subscriptions/check-alerts', {
        method: 'POST',
        headers: { 'x-api-key': key }
      });
      const data = await res.json().catch(() => ({}));
      notifyUser(res.ok ? `Checagem concluída (${data.dispatchesCount ?? 0} disparo(s)).` : 'Falha ao checar alertas.', 3500);
      fetchAdminDashboard();
    });

    const txForm = document.getElementById('transaction-form');
    const dateInput = document.getElementById('date');
    if (dateInput && !dateInput.value) dateInput.value = todayISO();

    txForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      const ok = addTransaction({
        description: document.getElementById('description')?.value,
        amount: parseCurrencyInput(document.getElementById('amount')?.value),
        date: document.getElementById('date')?.value || todayISO(),
        type: document.getElementById('type')?.value || 'expense',
        category: document.getElementById('category')?.value || 'Outros',
        totalInstallments: document.getElementById('installments')?.value || 1
      });
      if (ok) {
        txForm.reset();
        if (dateInput) dateInput.value = todayISO();
        notifyUser('Lançamento adicionado!', 2500);
      } else {
        notifyUser('Informe um valor válido.', 2500);
      }
    });

    document.getElementById('filter-start-date')?.addEventListener('change', (e) => {
      state.filterStartDate = e.target.value || '';
      saveState();
      renderTransactions();
    });
    document.getElementById('filter-end-date')?.addEventListener('change', (e) => {
      state.filterEndDate = e.target.value || '';
      saveState();
      renderTransactions();
    });
    document.getElementById('clear-filter-btn')?.addEventListener('click', () => {
      state.filterStartDate = '';
      state.filterEndDate = '';
      const s = document.getElementById('filter-start-date');
      const end = document.getElementById('filter-end-date');
      if (s) s.value = '';
      if (end) end.value = '';
      saveState();
      renderTransactions();
    });
    document.getElementById('print-report-btn')?.addEventListener('click', () => window.print());

    document.getElementById('goal-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const titleEl = document.getElementById('goal-title');
      const targetEl = document.getElementById('goal-target');
      const modeEl = document.getElementById('goal-link-mode');
      const name = String(titleEl?.value || '').trim();
      const targetAmount = Math.max(0, parseCurrencyInput(targetEl?.value) || 0);
      if (!name) {
        notifyUser('Informe o nome da meta.', 2500);
        return;
      }
      state.goals.push({
        id: `goal_${Date.now()}`,
        name,
        targetAmount,
        savedAmount: 0,
        linkMode: modeEl?.value || 'manual'
      });
      if (titleEl) titleEl.value = '';
      if (targetEl) targetEl.value = '';
      saveState();
      renderGoals();
      notifyUser(`Meta "${name}" salva!`, 2500);
    });

    document.getElementById('start-trial-7d-btn')?.addEventListener('click', () => {
      activatePlanFlow('trial_7d', 'trial', { pendingConfirmation: false });
    });

    document.getElementById('copy-pix-btn')?.addEventListener('click', async () => {
      const pixInput = document.getElementById('pix-key-input');
      const key = pixInput ? pixInput.value : '';
      try {
        if (navigator.clipboard && key) await navigator.clipboard.writeText(key);
      } catch (_) {}
      const planKey = getSelectedHtmlPlanKey();
      activatePlanFlow(planKey, 'pix', { pendingConfirmation: true });
    });

    document.getElementById('confirm-card-btn')?.addEventListener('click', () => {
      const planKey = getSelectedHtmlPlanKey();
      activatePlanFlow(planKey, 'card', { pendingConfirmation: false });
    });

    const voiceBtn = getVoiceButton();
    voiceBtn?.addEventListener('click', () => {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) {
        notifyUser('Reconhecimento de voz não suportado neste navegador.', 3500);
        return;
      }
      if (state.isRecording && activeRecognition) {
        activeRecognition.stop();
        return;
      }
      voiceTranscriptBuffer = '';
      activeRecognition = new SR();
      activeRecognition.lang = 'pt-BR';
      activeRecognition.interimResults = false;
      activeRecognition.maxAlternatives = 1;

      activeRecognition.onstart = () => {
        setVoiceRecordingUI(true);
        notifyUser('Ouvindo... fale o lançamento.', 0);
      };
      activeRecognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript || '';
        voiceTranscriptBuffer = transcript;
        const parsed = parseVoiceTransaction(transcript);
        showVoiceResultPreview(transcript, parsed);
        if (parsed) {
          addTransaction({ ...parsed, date: todayISO() });
          notifyUser(`Lançado por voz: ${parsed.description} (${formatBRL(parsed.amount)})`, 3500);
        } else {
          notifyUser('Não consegui identificar o valor falado.', 3000);
        }
      };
      activeRecognition.onerror = () => {
        setVoiceRecordingUI(false);
        notifyUser('Falha ao capturar áudio do microfone.', 3000);
      };
      activeRecognition.onend = () => {
        setVoiceRecordingUI(false);
        resetVoicePrompt();
      };
      activeRecognition.start();
    });

    document.getElementById('scan-receipt-btn')?.addEventListener('click', async () => {
      const fileInput = document.getElementById('receipt-file-input');
      const file = fileInput?.files?.[0];
      if (!file) {
        notifyUser('Selecione uma imagem de comprovante primeiro.', 3000);
        return;
      }
      if (isScanningReceipt) return;
      isScanningReceipt = true;
      notifyUser('Lendo comprovante...', 0);
      try {
        const Tesseract = window.ensureTesseractLoaded ? await window.ensureTesseractLoaded() : window.Tesseract;
        if (!Tesseract) {
          notifyUser('OCR local indisponível no momento.', 3500);
          return;
        }
        const signature = `${file.name}:${file.size}:${file.lastModified}`;
        const now = Date.now();
        if (signature === lastReceiptSignature && now - lastReceiptTimestamp < 4000) {
          notifyUser('Comprovante já processado recentemente.', 2500);
          return;
        }
        lastReceiptSignature = signature;
        lastReceiptTimestamp = now;

        const { data } = await Tesseract.recognize(file, 'por');
        const amount = extractPaidValueFromReceiptText(data?.text || '');
        if (amount) {
          const amtEl = document.getElementById('amount');
          const descEl = document.getElementById('description');
          if (amtEl) amtEl.value = String(amount);
          if (descEl && !descEl.value) descEl.value = 'Comprovante escaneado';
          notifyUser(`Valor encontrado: ${formatBRL(amount)}. Revise e salve.`, 4000);
        } else {
          notifyUser('Não foi possível identificar o valor total no comprovante.', 3500);
        }
      } catch (_) {
        notifyUser('Erro ao processar comprovante.', 3500);
      } finally {
        isScanningReceipt = false;
      }
    });
  }

  function init() {
    renderAll();
    bindEvents();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();