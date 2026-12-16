const STORAGE_TX_KEY = 'meu_financeiro_transactions';
const STORAGE_GOALS_KEY = 'meu_financeiro_goals';
const STORAGE_INSTALLMENTS_KEY = 'meu_financeiro_installments';
const STORAGE_HIDE_BALANCE_KEY = 'meu_financeiro_hide_balance';
const STORAGE_FIXED_INCOME_KEY = 'meu_financeiro_fixed_income';
const STORAGE_SUBSCRIPTION_KEY = 'meu_financeiro_subscription_meta';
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
let pendingCheckoutMode = 'trial';

function parseNumberValue(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const cleaned = String(value || '')
    .replace(/[^\d,.-]/g, '')
    .trim();
  if (!cleaned) return 0;

  if (cleaned.includes(',') && cleaned.includes('.')) {
    const normalized = cleaned.replace(/\./g, '').replace(',', '.');
    const num = Number(normalized);
    return Number.isFinite(num) ? num : 0;
  }

  if (cleaned.includes(',')) {
    const num = Number(cleaned.replace(',', '.'));
    return Number.isFinite(num) ? num : 0;
  }

  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function showMainAppScreen() {
  const authScreen =
    document.getElementById('auth-screen') ||
    document.getElementById('login-screen') ||
    document.querySelector('[data-auth-screen="true"]');
  const appScreen =
    document.getElementById('app-screen') ||
    document.getElementById('main-app') ||
    document.getElementById('dashboard-screen') ||
    document.querySelector('[data-main-app="true"]');

  if (authScreen) authScreen.style.display = 'none';
  if (appScreen) appScreen.style.display = '';
}

function renderTransactionsTable() {
  const listForSummary = Array.isArray(transactions) ? transactions : [];
  const tbody =
    document.getElementById('transactions-tbody') ||
    document.querySelector('#transactions-table tbody') ||
    document.querySelector('table tbody');

  if (tbody) {
    tbody.innerHTML = '';
    if (listForSummary.length === 0) {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td colspan="5" style="text-align: center; color: var(--text-muted, #94a3b8); padding: 14px;">
          Nenhum lançamento registrado ainda.
        </td>
      `;
      tbody.appendChild(tr);
    } else {
      listForSummary.forEach((tx) => {
        const tr = document.createElement('tr');
        const icon = typeof getCategoryIcon === 'function' ? getCategoryIcon(tx.category || 'Outros') : '';
        const dateText = typeof formatDateBr === 'function' ? formatDateBr(tx.date) : (tx.date || '');
        const amountFormatted =
          typeof formatCurrency === 'function'
            ? formatCurrency(tx.amount, true)
            : String(tx.amount ?? 0);
        tr.innerHTML = `
          <td>${dateText}</td>
          <td>${tx.description || 'Lançamento'}</td>
          <td>${icon} ${tx.category || 'Outros'}</td>
          <td>${tx.type === 'income' ? 'Entrada' : tx.type === 'investment' ? 'Investimento' : 'Saída'}</td>
          <td>${amountFormatted}</td>
        `;
        tbody.appendChild(tr);
      });
    }
  }

  if (typeof renderBalanceEvolutionChart === 'function') {
    renderBalanceEvolutionChart(listForSummary);
  }
  if (typeof updateMonthlyBudget === 'function') {
    updateMonthlyBudget(listForSummary);
  }
  ensureFixedIncomeControl();
}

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
  if (fixedMonthlyIncome <= 0) {
    return 'Não definida';
  }
  return typeof formatCurrency === 'function'
    ? formatCurrency(fixedMonthlyIncome, false)
    : `R$ ${fixedMonthlyIncome.toFixed(2).replace('.', ',')}`;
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

function getSubscriptionMeta() {
  try {
    const raw = localStorage.getItem(STORAGE_SUBSCRIPTION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function saveSubscriptionMeta(meta) {
  localStorage.setItem(STORAGE_SUBSCRIPTION_KEY, JSON.stringify(meta));
  return meta;
}

function isTrialCurrentlyActive(meta = getSubscriptionMeta()) {
  if (!meta || meta.planStatus !== 'trial_7_days' || !meta.trialEndsAt) {
    return false;
  }
  const endMs = new Date(meta.trialEndsAt).getTime();
  return Number.isFinite(endMs) && endMs > Date.now();
}

function saveSubscriptionTrialInfo({ name, email, phone, whatsappConsent }) {
  const now = new Date();
  const trialEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const existing = getSubscriptionMeta() || {};

  const meta = {
    ...existing,
    name: name ?? existing.name ?? '',
    email: email ?? existing.email ?? '',
    phone: phone !== undefined ? String(phone || '').replace(/\D/g, '') : (existing.phone || ''),
    whatsappConsent:
      whatsappConsent !== undefined ? Boolean(whatsappConsent) : Boolean(existing.whatsappConsent),
    whatsappConsentAt:
      whatsappConsent !== undefined
        ? (whatsappConsent ? now.toISOString() : null)
        : (existing.whatsappConsentAt || null),
    planStatus: existing.planStatus || 'trial_7_days',
    trialStartedAt: existing.trialStartedAt || now.toISOString(),
    trialEndsAt: existing.trialEndsAt || trialEnd.toISOString(),
    alertScheduledDays: {
      trialReminder: 6,
      renewalReminderBeforeDays: 3
    }
  };

  return saveSubscriptionMeta(meta);
}

async function submitLgpdCheckout({ name, email, phone, whatsappConsent, mode = 'trial' }) {
  const cleanName = String(name || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPhone = String(phone || '').replace(/\D/g, '');
  const hasConsent = Boolean(whatsappConsent);

  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Informe um e-mail válido para concluir o checkout e atender à LGPD.');
  }

  if (cleanPhone.length < 10) {
    throw new Error('Informe um telefone/WhatsApp válido com DDD para receber os alertas de vencimento.');
  }

  if (!hasConsent) {
    throw new Error('É obrigatório marcar o consentimento LGPD para envio de avisos via WhatsApp e e-mail.');
  }

  const isTrial = mode !== 'upgrade';
  const now = new Date();
  const trialEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const monthEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const expiresIso = (isTrial ? trialEnd : monthEnd).toISOString();

  const existing = getSubscriptionMeta() || {};
  const meta = {
    ...existing,
    name: cleanName || existing.name || cleanEmail.split('@')[0],
    email: cleanEmail,
    phone: cleanPhone,
    whatsappConsent: true,
    whatsappConsentAt: now.toISOString(),
    planStatus: isTrial ? 'trial_7_days' : 'active_subscription',
    planName: isTrial ? 'Teste Gratuito (7 dias)' : 'Assinatura Mensal',
    trialStartedAt: isTrial ? now.toISOString() : (existing.trialStartedAt || now.toISOString()),
    trialEndsAt: expiresIso,
    expiresAt: expiresIso,
    alertScheduledDays: {
      trialReminder: 6,
      renewalReminderBeforeDays: 3
    }
  };

  try {
    const response = await fetch(`${API_BASE_URL}/api/subscriptions/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: meta.name,
        email: cleanEmail,
        phone: cleanPhone,
        whatsapp: cleanPhone,
        mode: isTrial ? 'trial' : 'upgrade',
        isTrial,
        trialDays: isTrial ? 7 : 0,
        planName: meta.planName,
        expiresAt: expiresIso.split('T')[0],
        lgpdConsent: true,
        lgpdPurpose:
          'Envio de avisos formais sobre vencimento do período de teste ou assinatura contratada via e-mail e WhatsApp.'
      })
    });
    if (!response.ok && response.status !== 404) {
      const errBody = await response.json().catch(() => ({}));
      throw new Error(errBody.error || `Falha no checkout (HTTP ${response.status}).`);
    }
  } catch (err) {
    if (err && /HTTP\s+404|Failed to fetch|NetworkError/i.test(String(err.message || err))) {
      console.warn('Checkout sem rota ativa no servidor; salvando estado localmente.');
    } else if (err && err.message && !err.message.includes('checkout')) {
      throw err;
    }
  }

  saveSubscriptionMeta(meta);
  const currentSession = getSavedSession() || {};
  saveSession({
    ...currentSession,
    name: meta.name,
    email: cleanEmail,
    phone: cleanPhone,
    whatsappConsent: true
  });

  renderTrialStatusBanner();
  return meta;
}

function ensureLgpdCheckoutModal() {
  let modal = document.getElementById('lgpd-checkout-modal');
  if (modal) return modal;

  modal = document.createElement('div');
  modal.id = 'lgpd-checkout-modal';
  modal.style.cssText = `
    display: none;
    position: fixed;
    inset: 0;
    z-index: 9999;
    background: rgba(2, 6, 23, 0.78);
    backdrop-filter: blur(4px);
    align-items: center;
    justify-content: center;
    padding: 16px;
  `;

  modal.innerHTML = `
    <div style="width: 100%; max-width: 440px; background: #0f172a; color: #f8fafc; border: 1px solid rgba(148, 163, 184, 0.28); border-radius: 14px; padding: 22px; box-shadow: 0 20px 50px rgba(0, 0, 0, 0.55);">
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 12px;">
        <h3 id="lgpd-modal-title" style="margin: 0; font-size: 1.15rem; color: #f8fafc;">Checkout — Teste Grátis de 7 Dias</h3>
        <button type="button" id="lgpd-modal-close" aria-label="Fechar" style="background: transparent; border: none; color: #94a3b8; font-size: 1.3rem; cursor: pointer; padding: 2px 6px;">✕</button>
      </div>

      <p style="margin: 0 0 14px 0; font-size: 0.85rem; color: #cbd5e1; line-height: 1.45;">
        Preencha seus dados de contato e confirme o consentimento LGPD para ativar o plano e receber alertas de vencimento por WhatsApp e e-mail.
      </p>

      <form id="lgpd-checkout-form" style="display: flex; flex-direction: column; gap: 12px;">
        <div>
          <label for="lgpd-checkout-name" style="display: block; font-size: 0.82rem; color: #e2e8f0; margin-bottom: 4px;">Nome completo</label>
          <input id="lgpd-checkout-name" type="text" required placeholder="Seu nome" style="width: 100%; box-sizing: border-box; padding: 9px 12px; border-radius: 8px; border: 1px solid #334155; background: #1e293b; color: #f8fafc; font-size: 0.92rem;" />
        </div>

        <div>
          <label for="lgpd-checkout-email" style="display: block; font-size: 0.82rem; color: #e2e8f0; margin-bottom: 4px;">E-mail *</label>
          <input id="lgpd-checkout-email" type="email" required placeholder="seu@email.com" style="width: 100%; box-sizing: border-box; padding: 9px 12px; border-radius: 8px; border: 1px solid #334155; background: #1e293b; color: #f8fafc; font-size: 0.92rem;" />
        </div>

        <div>
          <label for="lgpd-checkout-phone" style="display: block; font-size: 0.82rem; color: #e2e8f0; margin-bottom: 4px;">Telefone / WhatsApp com DDD *</label>
          <input id="lgpd-checkout-phone" type="tel" required placeholder="(11) 99999-9999" style="width: 100%; box-sizing: border-box; padding: 9px 12px; border-radius: 8px; border: 1px solid #334155; background: #1e293b; color: #f8fafc; font-size: 0.92rem;" />
        </div>

        <label style="display: flex; align-items: flex-start; gap: 8px; font-size: 0.8rem; color: #cbd5e1; line-height: 1.4; cursor: pointer;">
          <input id="lgpd-checkout-consent" type="checkbox" required style="margin-top: 3px;" />
          <span>
            Autorizo expressamente (LGPD) o uso do meu e-mail e WhatsApp para envio de avisos de vencimento do período de teste ou assinatura.
          </span>
        </label>

        <div id="lgpd-checkout-feedback" style="display: none; font-size: 0.82rem; padding: 8px 10px; border-radius: 8px;"></div>

        <div style="display: flex; gap: 10px; justify-content: flex-end; margin-top: 4px;">
          <button type="button" id="lgpd-modal-cancel" style="padding: 9px 14px; border-radius: 8px; border: 1px solid #475569; background: transparent; color: #e2e8f0; cursor: pointer; font-size: 0.88rem;">
            Cancelar
          </button>
          <button type="submit" id="lgpd-modal-submit" style="padding: 9px 16px; border-radius: 8px; border: none; background: #2563eb; color: #ffffff; font-weight: 600; cursor: pointer; font-size: 0.88rem;">
            Confirmar e Ativar
          </button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(modal);

  const closeModal = () => {
    modal.style.display = 'none';
  };

  modal.querySelector('#lgpd-modal-close').addEventListener('click', closeModal);
  modal.querySelector('#lgpd-modal-cancel').addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });

  const form = modal.querySelector('#lgpd-checkout-form');
  const feedbackEl = modal.querySelector('#lgpd-checkout-feedback');
  const submitBtn = modal.querySelector('#lgpd-modal-submit');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    feedbackEl.style.display = 'none';
    submitBtn.disabled = true;
    submitBtn.textContent = 'Ativando...';

    try {
      await submitLgpdCheckout({
        name: modal.querySelector('#lgpd-checkout-name').value,
        email: modal.querySelector('#lgpd-checkout-email').value,
        phone: modal.querySelector('#lgpd-checkout-phone').value,
        whatsappConsent: modal.querySelector('#lgpd-checkout-consent').checked,
        mode: pendingCheckoutMode
      });
      closeModal();
    } catch (err) {
      feedbackEl.style.display = 'block';
      feedbackEl.style.background = 'rgba(239, 68, 68, 0.16)';
      feedbackEl.style.color = '#fca5a5';
      feedbackEl.textContent = err.message || 'Não foi possível concluir o checkout.';
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Confirmar e Ativar';
    }
  });

  return modal;
}

function openLgpdCheckoutModal(mode = 'trial') {
  const existingMeta = getSubscriptionMeta();
  if (mode === 'trial' && isTrialCurrentlyActive(existingMeta)) {
    renderTrialStatusBanner();
    return;
  }

  pendingCheckoutMode = mode === 'upgrade' ? 'upgrade' : 'trial';
  const modal = ensureLgpdCheckoutModal();
  const session = getSavedSession() || {};

  modal.querySelector('#lgpd-modal-title').textContent =
    pendingCheckoutMode === 'trial'
      ? 'Checkout — Teste Grátis de 7 Dias'
      : 'Checkout — Upgrade de Assinatura';

  modal.querySelector('#lgpd-checkout-name').value = existingMeta?.name || session.name || '';
  modal.querySelector('#lgpd-checkout-email').value = existingMeta?.email || session.email || '';
  modal.querySelector('#lgpd-checkout-phone').value = existingMeta?.phone || session.phone || '';
  modal.querySelector('#lgpd-checkout-consent').checked = Boolean(
    existingMeta?.whatsappConsent ?? session.whatsappConsent ?? true
  );

  const feedbackEl = modal.querySelector('#lgpd-checkout-feedback');
  feedbackEl.style.display = 'none';
  feedbackEl.textContent = '';

  modal.style.display = 'flex';
  modal.querySelector('#lgpd-checkout-email').focus();
}

function activateSevenDayTrial() {
  const existingMeta = getSubscriptionMeta();
  if (isTrialCurrentlyActive(existingMeta)) {
    renderTrialStatusBanner();
    return existingMeta;
  }
  openLgpdCheckoutModal('trial');
  return getSubscriptionMeta();
}

function renderTrialStatusBanner() {
  const textEl = document.getElementById('trial-status-text');
  const bannerEl = document.getElementById('trial-status-banner');
  const startBtn = document.getElementById('start-trial-7d-btn');
  if (!textEl) return;

  const meta = getSubscriptionMeta();
  if (!meta || !meta.trialEndsAt || meta.planStatus !== 'trial_7_days') {
    textEl.textContent =
      'Teste grátis de 7 dias disponível para ativação — inclui lembretes de teste e renovação via WhatsApp.';
    if (startBtn) {
      startBtn.disabled = false;
      startBtn.textContent = 'Ativar 7 Dias Grátis';
    }
    return;
  }

  const endMs = new Date(meta.trialEndsAt).getTime();
  const diffMs = endMs - Date.now();

  if (Number.isFinite(diffMs) && diffMs > 0) {
    const remainingDays = Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
    const endDateBr = new Date(endMs).toLocaleDateString('pt-BR');
    const waInfo = meta.whatsappConsent
      ? 'Alertas ativos no WhatsApp e e-mail.'
      : 'Ative o consentimento LGPD no checkout para receber alertas.';
    textEl.textContent = `Teste grátis de 7 dias ativo: restam ${remainingDays} dia(s) (até ${endDateBr}). ${waInfo}`;
    if (bannerEl) {
      bannerEl.style.background = 'rgba(16, 185, 129, 0.14)';
      bannerEl.style.borderColor = 'rgba(52, 211, 153, 0.45)';
    }
    if (startBtn) {
      startBtn.disabled = false;
      startBtn.textContent = 'Teste de 7 Dias Ativo';
    }
  } else {
    textEl.textContent =
      'Seu período de teste grátis de 7 dias foi concluído. Escolha o Plano Mensal ou Anual via PIX para continuar.';
    if (startBtn) {
      startBtn.disabled = false;
      startBtn.textContent = 'Reativar Teste de 7 Dias';
    }
  }
}

function initPlansAndTrialControls() {
  const startTrialBtn = document.getElementById('start-trial-7d-btn');
  const upgradeBtn =
    document.getElementById('upgrade-plan-btn') ||
    document.getElementById('start-upgrade-btn') ||
    document.querySelector('[data-open-checkout="upgrade"]');
  const copyPixBtn = document.getElementById('copy-pix-btn');
  const pixInput = document.getElementById('pix-key-input');

  ensureLgpdCheckoutModal();
  renderTrialStatusBanner();

  if (startTrialBtn) {
    startTrialBtn.addEventListener('click', (event) => {
      event.preventDefault();
      activateSevenDayTrial();
    });
  }

  if (upgradeBtn) {
    upgradeBtn.addEventListener('click', (event) => {
      event.preventDefault();
      openLgpdCheckoutModal('upgrade');
    });
  }

  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('button, a');
    if (!trigger) return;
    if (trigger.id === 'start-trial-7d-btn' || trigger.closest('#lgpd-checkout-modal')) return;

    const labelText = normalizeTextForMatch(trigger.textContent);
    if (labelText.includes('teste 7 dias') || labelText.includes('7 dias gratis') || labelText.includes('ativar 7 dias')) {
      event.preventDefault();
      activateSevenDayTrial();
    } else if (labelText === 'upgrade' || labelText.includes('fazer upgrade')) {
      event.preventDefault();
      openLgpdCheckoutModal('upgrade');
    }
  });

  if (copyPixBtn && pixInput) {
    copyPixBtn.addEventListener('click', async () => {
      const keyValue = pixInput.value || '';
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(keyValue);
        } else {
          pixInput.select();
          document.execCommand('copy');
        }
        const originalText = copyPixBtn.textContent;
        copyPixBtn.textContent = 'Chave Pix Copiada!';
        setTimeout(() => {
          copyPixBtn.textContent = originalText || 'Copiar Chave Pix';
        }, 2000);
      } catch (_) {
        // Falha silenciosa ao copiar para área de transferência
      }
    });
  }
}function initAuthForms() {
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

  if (registerForm) {
    registerForm.addEventListener('submit', async (event) => {
      event.preventDefault();

      const name = (document.getElementById('reg-name')?.value || '').trim();
      const email = (document.getElementById('reg-email')?.value || '').trim();
      const password = document.getElementById('reg-password')?.value || '';
      const phone = (document.getElementById('reg-phone')?.value || '').trim();
      const whatsappConsent = Boolean(document.getElementById('reg-whatsapp-consent')?.checked);

      if (!name || !email || !password) {
        return;
      }

      if (whatsappConsent && String(phone).replace(/\D/g, '').length < 10) {
        return;
      }

      const subMeta = saveSubscriptionTrialInfo({ name, email, phone, whatsappConsent });
      renderTrialStatusBanner();

      try {
        await fetch(`${API_BASE_URL}/api/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name,
            email,
            password,
            phone: subMeta.phone,
            whatsappConsent: subMeta.whatsappConsent,
            whatsappConsentAt: subMeta.whatsappConsentAt,
            trialEndsAt: subMeta.trialEndsAt
          })
        });
      } catch (_) {
        // Mantém fluxo local para resiliência
      }

      saveSession({ name, email, phone: subMeta.phone, whatsappConsent: subMeta.whatsappConsent });
      showMainAppScreen();
      renderTransactionsTable();
    });
  }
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

function formatGoalCurrency(val) {
  if (typeof formatCurrency === 'function') {
    return formatCurrency(val, false);
  }
  return `R$ ${Number(val || 0).toFixed(2).replace('.', ',')}`;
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
        ${formatGoalCurrency(current)} de ${formatGoalCurrency(target)}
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
      form.querySelectorAll('input[type="number"], input[type="text"]')[1];
    const currentInput =
      document.getElementById('goal-current') ||
      document.getElementById('goal-saved');

    const name = String(nameInput?.value || '').trim();
    const targetAmount = parseNumberValue(targetInput?.value);
    const currentAmount = parseNumberValue(currentInput?.value);

    if (!name || targetAmount <= 0) {
      return;
    }

    goals.push({
      id: String(Date.now()),
      name,
      targetAmount,
      currentAmount: Math.max(0, currentAmount)
    });

    saveGoals();
    renderGoalsSection();
    form.reset();
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  try {
    if (typeof loadGoals === 'function') loadGoals();
    if (typeof loadInstallmentPlans === 'function') loadInstallmentPlans();
    if (typeof initBalanceToggle === 'function') initBalanceToggle();
    if (typeof initAuthForms === 'function') initAuthForms();
    if (typeof initPlansAndTrialControls === 'function') initPlansAndTrialControls();
    if (typeof initGoalsForm === 'function') initGoalsForm();
    if (typeof renderGoalsSection === 'function') renderGoalsSection();

    if (typeof fetchTransactionsFromApi === 'function') {
      await fetchTransactionsFromApi();
    }
    if (typeof renderTransactionsTable === 'function') {
      renderTransactionsTable();
    }
  } catch (err) {
    console.error('Erro na inicialização do script.js:', err);
  }
});