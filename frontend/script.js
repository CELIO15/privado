(() => {
  'use strict';

  const STORAGE_KEY = 'meu_financeiro_state_v1';
  const SESSION_KEY = 'meu_financeiro_session_v1';
  const SUBSCRIPTION_ENDPOINT = '/api/subscriptions/checkout';

  const EXAMPLE_EMAILS = new Set([
    'cliente@exemplo.com',
    'exemplo@exemplo.com',
    'voce@dominio.com',
    'seu@email.com'
  ]);

  const PLAN_RULES = {
    trial_7d: { id: 'trial_7d', label: 'Teste Grátis (7 Dias)', priceBRL: 0, durationDays: 7, alertOnDay: 6 },
    monthly: { id: 'monthly', label: 'Plano Mensal', priceBRL: 19.9, durationDays: 30, alertOnDay: 27 },
    annual: { id: 'annual', label: 'Plano Anual', priceBRL: 149.9, durationDays: 365, alertOnDay: 358 }
  };

  let activeRecognition = null;
  let audioContext = null;
  let analyserNode = null;
  let micStream = null;
  let waveRafId = null;
  let lastReceiptSignature = '';
  let lastReceiptTimestamp = 0;
  let pendingCheckoutPlanKey = null;
  let isScanningReceipt = false;
  let checkoutContactValidated = false;
  let adminSubscriptionsCache = [];
  let currentSessionUser = null;

  const defaultState = () => ({
    transactions: [],
    goals: [],
    monthlyLimit: 0,
    hideBalance: false,
    revenuePeriod: 'all',
    filterStartDate: '',
    filterEndDate: '',
    filterType: '',
    filterSearch: '',
    subscription: null,
    lastNotificationDispatch: null,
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
    return (Number(value) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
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
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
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
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email ?? '').trim().toLowerCase());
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

  function parseCurrencyInput(raw) {
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
    const cleaned = String(raw ?? '')
      .replace(/R\$/gi, '').replace(/\s+/g, '')
      .replace(/\.(?=\d{3}(?:,|$))/g, '').replace(',', '.');
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : null;
  }

  function sanitizeReceiptAmount(val) {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0 || n > 10000000) return null;
    return Number(n.toFixed(2));
  }

  async function startAudioAnalyser() {
    if (!navigator.mediaDevices?.getUserMedia) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      stopAudioAnalyser();
      micStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      audioContext = new AudioCtx();
      const src = audioContext.createMediaStreamSource(micStream);
      analyserNode = audioContext.createAnalyser();
      analyserNode.fftSize = 64;
      src.connect(analyserNode);

      const bars = [...document.querySelectorAll('#voice-wave span')];
      const dataArr = new Uint8Array(analyserNode.frequencyBinCount);

      const loop = () => {
        if (!state.isRecording || !analyserNode || !bars.length) return;
        analyserNode.getByteFrequencyData(dataArr);
        bars.forEach((bar, i) => {
          const val = dataArr[i * 2] || 0;
          const h = Math.max(6, Math.min(25, Math.round(6 + (val / 255) * 19)));
          bar.style.height = `${h}px`;
        });
        waveRafId = requestAnimationFrame(loop);
      };
      waveRafId = requestAnimationFrame(loop);
    } catch (_) {}
  }

  function stopAudioAnalyser() {
    if (waveRafId) {
      cancelAnimationFrame(waveRafId);
      waveRafId = null;
    }
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop());
      micStream = null;
    }
    if (audioContext) {
      audioContext.close().catch(() => {});
      audioContext = null;
    }
    analyserNode = null;
  }

  function setVoiceWaveActive(active) {
    const isActive = Boolean(active);
    state.isRecording = isActive;
    const waveEl = document.getElementById('voice-wave');
    const btnEl = document.getElementById('start-record-btn');
    const bars = waveEl ? [...waveEl.querySelectorAll('span')] : [];

    if (waveEl) {
      waveEl.classList.toggle('active', isActive);
      waveEl.classList.toggle('is-recording', isActive);
      waveEl.setAttribute('data-recording', isActive ? 'true' : 'false');
    }
    if (btnEl) {
      btnEl.classList.toggle('active', isActive);
      btnEl.classList.toggle('is-recording', isActive);
      btnEl.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    }

    if (isActive) {
      startAudioAnalyser();
    } else {
      stopAudioAnalyser();
      bars.forEach((bar) => {
        bar.style.height = '';
        bar.style.opacity = '';
      });
    }
  }

  function normalizeVoiceText(raw) {
    return String(raw || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9,\.\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function scoreVoiceTranscript(normalized) {
    let investmentScore = 0;
    let incomeScore = 0;
    let expenseScore = 0;

    const invPatterns = [
      [/\binvestiment\w*\b/, 6],
      [/\binvest\w*\b/, 5],
      [/\baporte\w*\b/, 5],
      [/\b(acao|acoes|fii|fiis|tesouro|cdb|lci|lca|debenture|cripto|bitcoin|etf|bolsa|corretora|poupanca|renda fixa)\b/, 4]
    ];
    const incPatterns = [
      [/\b(entrada|entradas|receita|receitas|salario|salarios|renda|rendas)\b/, 6],
      [/\b(recebi|receber|entrou|ganhei|faturei|lucro|comissao|comissoes|reembolso|deposito|pix recebido|venda|vendas)\b/, 4]
    ];
    const expPatterns = [
      [/\b(saida|saidas|despesa|despesas|gasto|gastos|gastei|compra|compras|comprei|paguei|pagar|conta|contas|boleto|fatura)\b/, 4],
      [/\b(mercado|supermercado|alimentacao|lanche|almoco|jantar|padaria|acougue|farmacia|saude|aluguel|condominio|moradia|uber|combustivel|gasolina|veiculo)\b/, 2]
    ];

    for (const [re, w] of invPatterns) if (re.test(normalized)) investmentScore += w;
    for (const [re, w] of incPatterns) if (re.test(normalized)) incomeScore += w;
    for (const [re, w] of expPatterns) if (re.test(normalized)) expenseScore += w;

    return { investmentScore, incomeScore, expenseScore };
  }

  function parseVoiceTransaction(transcriptOrAlternatives) {
    const candidates = Array.isArray(transcriptOrAlternatives)
      ? transcriptOrAlternatives.map((t) => String(t || '').trim()).filter(Boolean)
      : [String(transcriptOrAlternatives || '').trim()].filter(Boolean);

    const raw = candidates[0] || '';
    const joinedNormalized = candidates.map(normalizeVoiceText).join(' | ');
    const scores = scoreVoiceTranscript(joinedNormalized);

    let type = 'expense';
    let category = 'Outros';

    if (scores.investmentScore > scores.incomeScore && scores.investmentScore >= scores.expenseScore && scores.investmentScore > 0) {
      type = 'investment';
      category = 'Investimentos';
    } else if (scores.incomeScore > scores.investmentScore && scores.incomeScore >= scores.expenseScore && scores.incomeScore > 0) {
      type = 'income';
      category = 'Salário';
    } else {
      type = 'expense';
      if (/(mercado|supermercado|alimentacao|lanche|almoco|jantar|padaria|acougue)/.test(joinedNormalized)) category = 'Alimentação';
      else if (/(aluguel|condominio|luz|agua|energia|moradia)/.test(joinedNormalized)) category = 'Moradia';
      else if (/(carro|combustivel|gasolina|uber|99|oficina|ipva|veiculo)/.test(joinedNormalized)) category = 'Veículo';
      else if (/(farmacia|medico|consulta|exame|saude)/.test(joinedNormalized)) category = 'Saúde';
    }

    const match = raw.match(/(?:r\$\s*|brl\s*)?(\d{1,3}(?:[.\s]\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?)/i);
    const amount = match ? sanitizeReceiptAmount(parseCurrencyInput(match[1])) : null;

    const description = raw
      .replace(/^(?:lancar|lançar|registrar|adicionar|colocar)\s+(?:uma?\s+)?(?:entrada|receita|saida|saída|despesa|investimento|aporte)?\s*(?:de\s+)?/i, '')
      .slice(0, 60)
      .trim() || (type === 'income' ? 'Entrada por voz' : type === 'investment' ? 'Investimento por voz' : 'Lançamento por voz');

    return { amount, type, category, description, raw, scores };
  }

  function loadImageElementFromFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = String(reader.result || '');
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async function preprocessReceiptImageForOcr(file) {
    if (!file || typeof document === 'undefined') return file;
    try {
      let source = null;
      let width = 0;
      let height = 0;
      let isBitmap = false;

      if (typeof createImageBitmap === 'function') {
        try {
          const bitmap = await createImageBitmap(file);
          source = bitmap;
          width = bitmap.width || 1;
          height = bitmap.height || 1;
          isBitmap = true;
        } catch (_) {
          source = null;
        }
      }

      if (!source) {
        const img = await loadImageElementFromFile(file);
        source = img;
        width = img.naturalWidth || img.width || 1;
        height = img.naturalHeight || img.height || 1;
      }

      const maxSide = 960;
      const scale = Math.min(1, maxSide / Math.max(width, height));
      const targetW = Math.max(1, Math.round(width * scale));
      const targetH = Math.max(1, Math.round(height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        if (isBitmap && source.close) source.close();
        return file;
      }
      ctx.filter = 'grayscale(100%) contrast(130%)';
      ctx.drawImage(source, 0, 0, targetW, targetH);
      if (isBitmap && source.close) source.close();

      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.75));
      return blob || file;
    } catch (_) {
      return file;
    }
  }

  async function extractTextFromPdfFile(file) {
    const pdfjsLib = window.ensurePdfJsLoaded ? await window.ensurePdfJsLoaded() : null;
    if (!pdfjsLib || !pdfjsLib.getDocument) return { text: '', pageBlob: null };

    const buffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: buffer });
    const pdf = await loadingTask.promise;
    const page = await pdf.getPage(1);

    const textContent = await page.getTextContent().catch(() => null);
    const text = textContent?.items?.map((it) => it.str).join(' ').trim() || '';
    if (text.length >= 12) return { text, pageBlob: null };

    const viewport = page.getViewport({ scale: 1.25 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) return { text: '', pageBlob: null };
    await page.render({ canvasContext: ctx, viewport }).promise;
    const pageBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.75));
    return { text: '', pageBlob };
  }

  function extractReceiptAmount(text) {
    const rawText = String(text || '');
    const currencyMatches = [...rawText.matchAll(/R\$\s*(\d{1,3}(?:[.\s]\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?)/gi)];
    if (currencyMatches.length) {
      const last = currencyMatches[currencyMatches.length - 1];
      return sanitizeReceiptAmount(parseCurrencyInput(last[1]));
    }
    const decimalMatches = [...rawText.matchAll(/\b(\d{1,3}(?:[.\s]\d{3})*,\d{2}|\d+\.\d{2})\b/g)];
    if (decimalMatches.length) {
      const last = decimalMatches[decimalMatches.length - 1];
      return sanitizeReceiptAmount(parseCurrencyInput(last[1]));
    }
    return null;
  }

  function applyAutoReceiptTransaction(amount, sourceLabel) {
    const descEl = document.getElementById('description');
    const amountEl = document.getElementById('amount');
    const dateEl = document.getElementById('date');
    const typeEl = document.getElementById('type');
    const catEl = document.getElementById('category');
    const instEl = document.getElementById('installments');

    const description = (descEl?.value || '').trim() || `Comprovante (${sourceLabel})`;
    const date = (dateEl?.value || '').trim() || todayISO();
    const type = typeEl?.value || 'expense';
    const category = catEl?.value || 'Outros';
    const totalInstallments = instEl?.value || 1;

    const added = addTransaction({ description, amount, date, type, category, totalInstallments });
    if (added) {
      if (descEl) descEl.value = '';
      if (amountEl) amountEl.value = '';
      if (instEl) instEl.value = '';
      if (dateEl && !dateEl.value) dateEl.value = todayISO();
      notifyUser(`Lançado automaticamente: ${formatBRL(amount)}`, 4000);
      return true;
    }
    return false;
  }

  async function runReceiptOcr(file) {
    if (!file || isScanningReceipt) {
      if (!file) notifyUser('Tire uma foto ou selecione uma imagem/PDF.', 2500);
      return;
    }
    const sig = `${file.name || 'comprovante'}:${file.size}:${file.lastModified || 0}`;
    if (sig === lastReceiptSignature && Date.now() - lastReceiptTimestamp < 3000) return;
    lastReceiptSignature = sig;
    lastReceiptTimestamp = Date.now();

    isScanningReceipt = true;
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
    notifyUser(isPdf ? 'Lendo PDF do comprovante...' : 'Lendo comprovante...', 0);

    try {
      let amount = null;

      if (isPdf) {
        const pdfResult = await extractTextFromPdfFile(file);
        amount = extractReceiptAmount(pdfResult.text);
        if (!amount && pdfResult.pageBlob) {
          const Tesseract = window.ensureTesseractLoaded ? await window.ensureTesseractLoaded() : null;
          if (Tesseract) {
            const { data } = await Tesseract.recognize(pdfResult.pageBlob, 'por');
            amount = extractReceiptAmount(data?.text || '');
          }
        }
      } else {
        const Tesseract = window.ensureTesseractLoaded ? await window.ensureTesseractLoaded() : null;
        if (!Tesseract) {
          notifyUser('OCR indisponível no momento.', 3000);
          return;
        }
        const preparedImage = await preprocessReceiptImageForOcr(file);
        const { data } = await Tesseract.recognize(preparedImage, 'por');
        amount = extractReceiptAmount(data?.text || '');
      }

      if (amount) {
        applyAutoReceiptTransaction(amount, isPdf ? 'PDF' : 'Foto');
      } else {
        const amountEl = document.getElementById('amount');
        if (amountEl) amountEl.focus();
        notifyUser('Não foi possível identificar o valor total. Informe manualmente.', 4000);
      }
    } finally {
      isScanningReceipt = false;
    }
  }

  function getSessionUser() {
    if (currentSessionUser) return currentSessionUser;
    try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch (_) { return null; }
  }

  function setSessionUser(user) {
    currentSessionUser = user || null;
    try {
      if (!user) localStorage.removeItem(SESSION_KEY);
      else localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    } catch (_) {}
  }

  function isAdminRole() { return getSessionUser()?.role === 'admin'; }

  function syncAdminNavVisibility() {
    const navAdminBtn = document.getElementById('nav-admin-btn');
    if (!navAdminBtn) return;
    const allowed = isAdminRole();
    navAdminBtn.setAttribute('data-admin-unlocked', allowed ? 'true' : 'false');
    if (!allowed) {
      const adminSec = document.getElementById('admin-section');
      if (adminSec && adminSec.style.display !== 'none') switchSection('dashboard-section');
    }
  }

  function getUserStorageKey() {
    const session = getSessionUser();
    const email = session && session.email ? String(session.email).toLowerCase() : 'guest';
    return `${STORAGE_KEY}:${email}`;
  }

  function sanitizeLoadedState(loaded) {
    const merged = { ...defaultState(), ...(loaded || {}) };
    if (!['all', 'year', 'month', 'day'].includes(merged.revenuePeriod)) merged.revenuePeriod = 'all';
    const subEmail = String(merged.subscription?.contact?.email ?? '').trim().toLowerCase();
    if (subEmail && EXAMPLE_EMAILS.has(subEmail)) {
      merged.subscription = { ...merged.subscription, contact: { ...merged.subscription.contact, email: '' } };
    }
    return merged;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(getUserStorageKey());
      return raw ? sanitizeLoadedState(JSON.parse(raw)) : defaultState();
    } catch (_) { return defaultState(); }
  }

  function saveState() {
    try { localStorage.setItem(getUserStorageKey(), JSON.stringify(state)); } catch (_) {}
  }

  function notifyUser(message, duration = 3200) {
    let toast = document.getElementById('mf-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'mf-toast';
      toast.setAttribute('role', 'status');
      toast.style.cssText =
        'position:fixed;right:18px;bottom:18px;z-index:9999;max-width:380px;padding:11px 15px;border-radius:10px;background:#0f172a;color:#f8fafc;border:1px solid rgba(148,163,184,0.35);box-shadow:0 10px 25px rgba(0,0,0,0.45);font-size:0.86rem;font-weight:600;display:none;';
      document.body.appendChild(toast);
    }
    toast.textContent = String(message ?? '');
    toast.style.display = 'block';

    const statusEl = document.getElementById('voice-status');
    if (statusEl && /ouvindo|microfone|voz|áudio|audio|falha|permissão|comprovante|nota|enviado|lançado/i.test(String(message ?? ''))) {
      statusEl.textContent = String(message ?? '');
    }

    clearTimeout(notifyUser._timer);
    if (duration > 0) notifyUser._timer = setTimeout(() => { toast.style.display = 'none'; }, duration);
  }

  async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 12000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { credentials: 'include', ...options, signal: controller.signal });
      const data = await res.json().catch(() => ({}));
      return { res, data };
    } finally { clearTimeout(timer); }
  }

  function downloadCsv(filename, headers, rows) {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = '\uFEFF' + [headers.map(esc).join(';'), ...rows.map((r) => r.map(esc).join(';'))].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function computeSummary() {
    let income = 0, expense = 0, investment = 0;
    for (const tx of state.transactions || []) {
      const amt = Number(tx.amount) || 0;
      if (tx.type === 'income') income += amt;
      else if (tx.type === 'investment') investment += amt;
      else expense += amt;
    }
    return { income, expense, investment, balance: income - expense - investment, referenceIncome: income };
  }

  function computeAccumulatedRevenue(period = state.revenuePeriod) {
    const today = todayISO();
    const yearPrefix = today.slice(0, 4);
    const monthPrefix = today.slice(0, 7);
    let total = 0, count = 0;
    for (const tx of state.transactions || []) {
      if (tx.type !== 'income') continue;
      const d = String(tx.date || '').slice(0, 10);
      if (period === 'year' && !d.startsWith(yearPrefix)) continue;
      if (period === 'month' && !d.startsWith(monthPrefix)) continue;
      if (period === 'day' && d !== today) continue;
      total += Number(tx.amount) || 0;
      count += 1;
    }
    const labels = { all: 'Geral', year: `Ano ${yearPrefix}`, month: `Mês ${formatDateBR(today).slice(3)}`, day: `Hoje (${formatDateBR(today)})` };
    return { total: Number(total.toFixed(2)), count, label: labels[period] || 'Geral' };
  }

  function getTrialCountdownInfo(sub) {
    if (!sub || sub.status === 'pending_pix_confirmation') return null;
    if (sub.planId !== 'trial_7d' && sub.paymentMethod !== 'trial') return null;
    const daysLeft = diffDaysISO(todayISO(), sub.expirationDate);
    if (daysLeft < 0) return { expired: true, daysLeft: 0, badgeText: 'Teste encerrado', detailText: `Venceu em ${formatDateBR(sub.expirationDate)}` };
    if (daysLeft === 0) return { expired: false, daysLeft: 0, badgeText: 'Vence hoje', detailText: 'Último dia do teste grátis' };
    return { expired: false, daysLeft, badgeText: `${daysLeft} ${daysLeft === 1 ? 'dia restante' : 'dias restantes'}`, detailText: `Vence em ${formatDateBR(sub.expirationDate)}` };
  }

  function renderSidebarPlanBadge() {
    const badge = document.getElementById('sidebar-plan-badge');
    if (!badge) return;
    const sub = state.subscription;
    if (!sub) { badge.textContent = 'TRIAL'; return; }
    if (sub.status === 'pending_pix_confirmation') { badge.textContent = 'PIX'; return; }
    const countdown = getTrialCountdownInfo(sub);
    if (countdown) { badge.textContent = countdown.expired ? 'EXPIRADO' : `TRIAL · ${countdown.daysLeft}D`; return; }
    badge.textContent = sub.planId === 'annual' ? 'PRO ANUAL' : 'PRO';
  }

  function getSubscriptionAlertMeta(sub) {
    if (!sub) return { tone: 'info', badge: 'Disponível', message: 'Período gratuito de 7 dias disponível para ativação.' };
    if (sub.status === 'pending_pix_confirmation') return { tone: 'warn', badge: 'PIX pendente', message: `Chave PIX copiada para ${sub.planLabel}. Aguardando confirmação do pagamento para ativar.` };
    const optedOut = Boolean(sub.notifications && sub.notifications.optedOut);
    const today = todayISO();
    const daysToExp = diffDaysISO(today, sub.expirationDate);
    const daysToAlert = diffDaysISO(today, sub.alertDate);
    if (daysToExp < 0) return { tone: 'danger', badge: 'Vencido', message: `${sub.planLabel} venceu em ${formatDateBR(sub.expirationDate)}. Renove ou faça upgrade para continuar.` };
    if (optedOut) return { tone: 'muted', badge: 'Avisos pausados', message: `${sub.planLabel} • Vence em ${formatDateBR(sub.expirationDate)}.` };
    if (daysToAlert <= 0) return { tone: 'warn', badge: 'Alerta de vencimento', message: `Atenção: seu ${sub.planLabel} vence em ${daysToExp} dia(s) (${formatDateBR(sub.expirationDate)}).` };
    return { tone: 'ok', badge: 'Ativo', message: `${sub.planLabel} ativo • Vencimento em ${formatDateBR(sub.expirationDate)}.` };
  }

  function renderHomeSubscriptionAlert() {
    const banner = document.getElementById('home-subscription-banner');
    const badgeEl = document.getElementById('home-sub-badge');
    const textEl = document.getElementById('home-sub-text');
    const countdownEl = document.getElementById('home-trial-countdown');
    if (!banner || !badgeEl || !textEl) return;

    const meta = getSubscriptionAlertMeta(state.subscription);
    const palette = {
      info: { border: 'rgba(56,189,248,0.4)', bg: 'rgba(14,165,233,0.12)', badge: '#38bdf8' },
      ok: { border: 'rgba(52,211,153,0.4)', bg: 'rgba(16,185,129,0.12)', badge: '#34d399' },
      warn: { border: 'rgba(251,191,36,0.5)', bg: 'rgba(245,158,11,0.16)', badge: '#fbbf24' },
      danger: { border: 'rgba(248,113,113,0.5)', bg: 'rgba(239,68,68,0.16)', badge: '#f87171' },
      muted: { border: 'rgba(148,163,184,0.35)', bg: 'rgba(148,163,184,0.12)', badge: '#94a3b8' }
    }[meta.tone];

    banner.style.borderColor = palette.border;
    banner.style.background = palette.bg;
    badgeEl.style.background = palette.badge;
    badgeEl.textContent = meta.badge;
    textEl.textContent = meta.message;

    const countdown = getTrialCountdownInfo(state.subscription);
    if (countdownEl) {
      if (countdown) { countdownEl.style.display = 'inline-flex'; countdownEl.textContent = countdown.badgeText; }
      else countdownEl.style.display = 'none';
    }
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
      state.monthlyLimit = Math.max(0, Number(document.getElementById('monthly-limit-input').value) || 0);
      saveState();
      renderDashboard();
      notifyUser('Receita mensal atualizada.', 2500);
    });
  }

  function renderBalanceEvolutionChart() {
    const container = document.getElementById('balance-evolution-chart');
    if (!container) return;
    const sorted = [...state.transactions].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    const points = [{ label: 'Início', value: 0 }];
    let running = 0;
    for (const tx of sorted) {
      const amt = Number(tx.amount) || 0;
      running += tx.type === 'income' ? amt : -amt;
      const d = String(tx.date || '').slice(5, 10);
      points.push({ label: d ? `${d.slice(3, 5)}/${d.slice(0, 2)}` : '', value: Number(running.toFixed(2)) });
    }
    if (points.length === 1) points.push({ label: 'Hoje', value: 0 });

    const width = 680, height = 195, padX = 36, padTop = 22, padBottom = 30;
    const innerW = width - padX * 2, innerH = height - padTop - padBottom;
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
    const mask = (v) => (state.hideBalance ? 'R$ ••••' : formatBRL(v));

    container.innerHTML = `
      <svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" preserveAspectRatio="none" style="display:block;overflow:visible;">
        <defs>
          <linearGradient id="blueAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#3b82f6" stop-opacity="0.72" />
            <stop offset="100%" stop-color="#0f172a" stop-opacity="0.02" />
          </linearGradient>
        </defs>
        <line x1="${padX}" y1="${padTop}" x2="${width - padX}" y2="${padTop}" stroke="rgba(148,163,184,0.16)" stroke-dasharray="4 4" />
        <line x1="${padX}" y1="${baselineY}" x2="${width - padX}" y2="${baselineY}" stroke="rgba(148,163,184,0.22)" />
        <path d="${areaPath}" fill="url(#blueAreaGrad)" />
        <path d="${linePath}" fill="none" stroke="#38bdf8" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />
        <text x="${padX}" y="${padTop - 6}" fill="#94a3b8" font-size="11">${escapeHtml(mask(maxVal))}</text>
        <text x="${padX}" y="${baselineY - 6}" fill="#94a3b8" font-size="11">${escapeHtml(mask(minVal))}</text>
        <text x="${width - padX}" y="${padTop - 6}" text-anchor="end" fill="#93c5fd" font-size="11" font-weight="700">Atual: ${escapeHtml(mask(lastPt.value))}</text>
      </svg>
    `;
  }

  function renderDashboard() {
    renderHomeSubscriptionAlert();
    const { income, expense, investment, balance, referenceIncome } = computeSummary();
    const mask = (v) => (state.hideBalance ? 'R$ ••••' : formatBRL(v));
    const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };

    setTxt('balance-value', mask(balance));
    setTxt('income-value', mask(income));
    setTxt('expense-value', mask(expense));
    setTxt('investment-value', mask(investment));

    const revenue = computeAccumulatedRevenue(state.revenuePeriod);
    setTxt('revenue-accumulated-value', mask(revenue.total));
    setTxt('revenue-period-label', revenue.label);
    document.querySelectorAll('.revenue-period-btn').forEach((btn) => btn.classList.toggle('active', btn.dataset.period === state.revenuePeriod));

    const ref = Number(state.monthlyLimit) > 0 ? Number(state.monthlyLimit) : 0;
    const pct = ref > 0 ? Math.min(100, Math.max(0, Math.round((expense / ref) * 100))) : 0;
    const bar = document.getElementById('monthly-consumption-bar');
    if (bar) bar.style.width = `${pct}%`;
    setTxt('monthly-consumption-label', state.hideBalance ? '••% da receita' : ref > 0 ? `${pct}% de ${formatBRL(ref)}` : 'Defina sua receita mensal');
    setTxt(
      'monthly-alert-message',
      state.hideBalance ? 'Valores ocultos no modo privacidade.'
        : ref <= 0 ? 'Informe abaixo a sua receita mensal para acompanhar o consumo.'
          : expense > ref ? `Atenção: consumo acima da sua receita (${formatBRL(ref)}).`
            : `Receita de referência: ${formatBRL(ref)} (entradas: ${formatBRL(referenceIncome)}).`
    );

    ensureEditableMonthlyLimitControl();
    renderBalanceEvolutionChart();
  }

  function getFilteredTransactions() {
    const q = String(state.filterSearch || '').trim().toLowerCase();
    return (state.transactions || []).filter((tx) => {
      const d = String(tx.date || '').slice(0, 10);
      if (state.filterStartDate && d < state.filterStartDate) return false;
      if (state.filterEndDate && d > state.filterEndDate) return false;
      if (state.filterType && tx.type !== state.filterType) return false;
      if (q) {
        const hay = `${tx.description || ''} ${tx.category || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderTransactions() {
    const tbody = document.getElementById('transactions-tbody');
    if (!tbody) return;
    const filtered = getFilteredTransactions();
    const countEl = document.getElementById('transactions-count-label');
    if (countEl) countEl.textContent = `${filtered.length} registro(s) exibido(s)`;

    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="6" style="color:var(--text-secondary);padding:14px;">Nenhum lançamento encontrado com os filtros atuais.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered
      .map((tx) => {
        const isIncome = tx.type === 'income';
        const isInv = tx.type === 'investment';
        const sign = isIncome ? '+' : '-';
        const color = isIncome ? '#10b981' : isInv ? '#3b82f6' : '#ef4444';
        const typeLabel = isIncome ? 'Entrada' : isInv ? 'Investimento' : 'Saída';
        const badge = tx.totalInstallments > 1 ? ` <small style="color:var(--text-secondary);">(${tx.installmentNumber || 1}/${tx.totalInstallments}x)</small>` : '';
        const amountText = state.hideBalance ? `${sign} R$ ••••` : `${sign} ${formatBRL(tx.amount)}`;

        return `
          <tr data-id="${escapeHtml(tx.id)}">
            <td>${formatDateBR(tx.date)}</td>
            <td>${escapeHtml(tx.description)}${badge}</td>
            <td>${escapeHtml(tx.category || 'Outros')}</td>
            <td>${typeLabel}</td>
            <td style="color:${color};font-weight:700;white-space:nowrap;">${amountText}</td>
            <td class="no-print">
              <button type="button" class="delete-tx-btn" data-delete-id="${escapeHtml(tx.id)}" title="Excluir lançamento" aria-label="Excluir lançamento" style="background:transparent;border:none;color:#f87171;cursor:pointer;padding:4px 6px;border-radius:6px;font-size:0.95rem;">🗑️</button>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('.delete-tx-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.transactions = state.transactions.filter((item) => item.id !== btn.dataset.deleteId);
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
      if (!groups.has(key)) groups.set(key, { key, description: tx.description || 'Compra parcelada', category: tx.category || 'Outros', totalInstallments: total, items: [] });
      groups.get(key).items.push(tx);
    }
    return [...groups.values()].map((g) => {
      g.items.sort((a, b) => (Number(a.installmentNumber) || 0) - (Number(b.installmentNumber) || 0));
      const totalAmount = g.items.reduce((s, it) => s + (Number(it.amount) || 0), 0);
      const paidItems = g.items.filter((it) => Boolean(it.isPaid));
      const pendingItems = g.items.filter((it) => !Boolean(it.isPaid));
      const paidAmount = paidItems.reduce((s, it) => s + (Number(it.amount) || 0), 0);
      return {
        ...g,
        totalAmount: Number(totalAmount.toFixed(2)),
        paidAmount: Number(paidAmount.toFixed(2)),
        remainingAmount: Number(Math.max(0, totalAmount - paidAmount).toFixed(2)),
        paidCount: paidItems.length,
        remainingCount: pendingItems.length,
        nextPending: pendingItems[0] || null,
        lastPaid: paidItems[paidItems.length - 1] || null,
        progressPct: g.items.length ? Math.round((paidItems.length / g.items.length) * 100) : 0
      };
    });
  }

  function renderInstallments() {
    const listEl = document.getElementById('installments-list');
    if (!listEl) return;
    const groups = groupInstallments();
    if (!groups.length) {
      listEl.innerHTML = '<p style="color:var(--text-secondary);font-size:0.9rem;">Nenhuma compra parcelada cadastrada.</p>';
      return;
    }
    const mask = (v) => (state.hideBalance ? 'R$ ••••' : formatBRL(v));
    listEl.innerHTML = groups.map((g) => `
      <div class="card" style="margin:0;padding:15px;display:flex;flex-direction:column;gap:10px;">
        <div style="display:flex;justify-content:space-between;gap:8px;">
          <div><strong>${escapeHtml(g.description)}</strong><div style="font-size:0.78rem;color:var(--text-secondary);">${escapeHtml(g.category)} • ${g.paidCount}/${g.totalInstallments} pagas</div></div>
          <span style="color:${g.remainingCount === 0 ? '#34d399' : '#fbbf24'};font-size:0.8rem;font-weight:700;">${g.remainingCount === 0 ? 'Quitada' : `${g.remainingCount} restante(s)`}</span>
        </div>
        <div style="width:100%;height:7px;background:rgba(255,255,255,0.08);border-radius:999px;overflow:hidden;">
          <div style="width:${g.progressPct}%;height:100%;background:${g.remainingCount === 0 ? '#10b981' : '#f59e0b'};"></div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;font-size:0.8rem;color:var(--text-secondary);">
          <div>Total<br><strong style="color:var(--text-primary);">${mask(g.totalAmount)}</strong></div>
          <div>Pago<br><strong style="color:#34d399;">${mask(g.paidAmount)}</strong></div>
          <div>Resta<br><strong style="color:#fbbf24;">${mask(g.remainingAmount)}</strong></div>
        </div>
        <div style="display:flex;gap:6px;justify-content:flex-end;">
          ${g.nextPending ? `<button type="button" class="pay-next-installment-btn btn-primary" data-tx-id="${escapeHtml(g.nextPending.id)}" style="padding:6px 11px;font-size:0.8rem;">Pagar 1 Parcela</button>` : ''}
          ${g.lastPaid ? `<button type="button" class="undo-installment-btn btn-secondary" data-tx-id="${escapeHtml(g.lastPaid.id)}" style="padding:6px 10px;font-size:0.8rem;">Desfazer</button>` : ''}
        </div>
      </div>
    `).join('');

    listEl.querySelectorAll('.pay-next-installment-btn').forEach((btn) => btn.addEventListener('click', () => {
      const tx = state.transactions.find((t) => t.id === btn.dataset.txId);
      if (!tx) return;
      tx.isPaid = true;
      saveState();
      renderInstallments();
      renderTransactions();
    }));
    listEl.querySelectorAll('.undo-installment-btn').forEach((btn) => btn.addEventListener('click', () => {
      const tx = state.transactions.find((t) => t.id === btn.dataset.txId);
      if (!tx) return;
      tx.isPaid = false;
      saveState();
      renderInstallments();
      renderTransactions();
    }));
  }

  function renderGoals() {
    const listEl = document.getElementById('goals-list');
    if (!listEl) return;
    const { balance, referenceIncome } = computeSummary();
    if (!state.goals?.length) {
      listEl.innerHTML = '<p style="color:var(--text-secondary);font-size:0.9rem;">Nenhuma meta cadastrada ainda.</p>';
      return;
    }
    const mask = (v) => (state.hideBalance ? 'R$ ••••' : formatBRL(v));
    listEl.innerHTML = state.goals.map((g, idx) => {
      const target = Math.max(0, Number(g.targetAmount) || 0);
      const current = g.linkMode === 'balance' ? Math.max(0, balance) : g.linkMode === 'income' ? Math.max(0, referenceIncome) : Math.max(0, Number(g.savedAmount) || 0);
      const pct = target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0;
      return `
        <div class="card goal-card" style="margin:0;padding:14px 16px;display:flex;flex-direction:column;gap:8px;">
          <div style="display:flex;justify-content:space-between;"><strong>${escapeHtml(g.name)}</strong><span style="color:#93c5fd;font-weight:700;">${pct}%</span></div>
          <div style="font-size:0.84rem;color:var(--text-secondary);">${mask(current)} de ${target > 0 ? mask(target) : 'Sem alvo'}</div>
          <div style="width:100%;height:8px;background:rgba(255,255,255,0.08);border-radius:999px;overflow:hidden;">
            <div style="width:${pct}%;height:100%;background:${pct >= 100 ? '#10b981' : '#3b82f6'};"></div>
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" class="goal-add-btn btn-secondary" data-goal-idx="${idx}" style="padding:5px 10px;font-size:0.78rem;">+ Aportar</button>
            <button type="button" class="goal-delete-btn" data-goal-idx="${idx}" style="background:transparent;border:1px solid rgba(248,113,113,0.35);color:#f87171;padding:5px 10px;border-radius:6px;font-size:0.78rem;cursor:pointer;">Excluir</button>
          </div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('.goal-add-btn').forEach((btn) => btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.goalIdx);
      const val = sanitizeReceiptAmount(parseCurrencyInput(window.prompt('Valor do aporte (R$):', '100')));
      if (!val || !state.goals[idx]) return;
      state.goals[idx].savedAmount = Number(((Number(state.goals[idx].savedAmount) || 0) + val).toFixed(2));
      saveState();
      renderGoals();
    }));
    listEl.querySelectorAll('.goal-delete-btn').forEach((btn) => btn.addEventListener('click', () => {
      state.goals.splice(Number(btn.dataset.goalIdx), 1);
      saveState();
      renderGoals();
    }));
  }function ensureCheckoutContactInputs() {
    const plansSection = document.getElementById('plans-section');
    if (!plansSection || document.getElementById('checkout-contact-box')) return;
    const card = plansSection.querySelector('.card');
    if (!card) return;

    const box = document.createElement('div');
    box.id = 'checkout-contact-box';
    box.style.cssText = 'border:1px solid rgba(56,189,248,0.45);background:rgba(15,23,42,0.75);border-radius:12px;padding:14px;margin:14px 0;';
    box.innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;">
        <div class="form-group" style="margin:0;">
          <label for="checkout-email">E-mail para avisos *</label>
          <input id="checkout-email" type="email" autocomplete="off" placeholder="Digite o e-mail do assinante" value="" />
        </div>
        <div class="form-group" style="margin:0;">
          <label for="checkout-whatsapp">WhatsApp (DDD + número) *</label>
          <input id="checkout-whatsapp" type="tel" inputmode="numeric" autocomplete="off" placeholder="(11) 99999-9999" value="" />
        </div>
      </div>
      <div id="checkout-contact-feedback" style="display:none;margin-top:10px;border:1px solid rgba(148,163,184,0.35);border-radius:8px;padding:8px 10px;font-size:0.8rem;font-weight:600;"></div>
    `;
    const statusCard = document.getElementById('subscription-status-card');
    if (statusCard) card.insertBefore(box, statusCard);
    else card.appendChild(box);

    document.getElementById('checkout-whatsapp')?.addEventListener('input', (e) => {
      e.target.value = formatPhoneBRInput(e.target.value);
      checkoutContactValidated = false;
    });
  }

  function resolveCheckoutContact() {
    const emailInput = document.getElementById('checkout-email');
    const phoneInput = document.getElementById('checkout-whatsapp');
    const email = String(emailInput?.value || '').trim().toLowerCase();
    const phone = normalizePhoneBR(phoneInput?.value || '');
    const fb = document.getElementById('checkout-contact-feedback');

    if (!isValidEmail(email) || !isValidPhoneBR(phone)) {
      const msg = 'Informe um e-mail válido e WhatsApp com DDD (10 ou 11 dígitos).';
      if (fb) { fb.style.display = 'block'; fb.style.color = '#fca5a5'; fb.textContent = msg; }
      return { ok: false, error: msg };
    }
    checkoutContactValidated = true;
    if (fb) { fb.style.display = 'block'; fb.style.color = '#6ee7b7'; fb.textContent = 'Contato validado para envio do aviso.'; }
    return { ok: true, email, phone };
  }

  function resolvePlanKey(rawKey) {
    const k = String(rawKey || '').toLowerCase();
    if (k.includes('trial') || k.includes('7')) return 'trial_7d';
    if (k.includes('annual') || k.includes('anual')) return 'annual';
    return 'monthly';
  }

  function getSelectedHtmlPlanKey() {
    const checked = document.querySelector('input[name="plan"]:checked');
    return resolvePlanKey(checked ? checked.value : pendingCheckoutPlanKey || 'trial_7d');
  }

  async function activatePlanFlow(planKey, paymentMethod, options = {}) {
    const contact = resolveCheckoutContact();
    if (!contact.ok) { notifyUser(contact.error, 3800); return; }

    const rule = PLAN_RULES[resolvePlanKey(planKey)] || PLAN_RULES.monthly;
    const startDate = todayISO();
    const isPendingPix = paymentMethod === 'pix' && options.pendingConfirmation === true;

    const record = {
      subscriptionId: `sub_${Date.now()}`,
      planId: rule.id,
      planLabel: rule.label,
      priceBRL: rule.priceBRL,
      paymentMethod,
      status: isPendingPix ? 'pending_pix_confirmation' : 'active',
      startDate,
      alertDate: addDaysISO(startDate, rule.alertOnDay),
      expirationDate: addDaysISO(startDate, rule.durationDays),
      notifications: { whatsappEnabled: true, emailEnabled: true, optedOut: false }
    };

    state.subscription = record;
    saveState();

    const { res, data } = await fetchJsonWithTimeout(SUBSCRIPTION_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscriptionId: record.subscriptionId,
        planId: record.planId,
        planName: record.planLabel,
        priceBRL: record.priceBRL,
        mode: record.planId === 'trial_7d' ? 'trial' : 'upgrade',
        isTrial: record.planId === 'trial_7d',
        paymentMethod,
        status: record.status,
        startDate: record.startDate,
        alertDate: record.alertDate,
        expirationDate: record.expirationDate,
        expiresAt: new Date(`${record.expirationDate}T23:59:59.000Z`).toISOString(),
        email: contact.email,
        phone: contact.phone,
        whatsapp: contact.phone,
        whatsappConsent: true
      })
    });

    if (res.ok && data?.dispatch) {
      state.lastNotificationDispatch = data.dispatch;
      saveState();
    }

    const emailEl = document.getElementById('checkout-email');
    const phoneEl = document.getElementById('checkout-whatsapp');
    const fbEl = document.getElementById('checkout-contact-feedback');
    if (emailEl) emailEl.value = '';
    if (phoneEl) phoneEl.value = '';
    if (fbEl) { fbEl.style.display = 'none'; fbEl.textContent = ''; }
    checkoutContactValidated = false;

    renderAll();
    notifyUser(res.ok ? (data.message || `${record.planLabel} registrado.`) : (data.error || 'Não foi possível sincronizar agora.'), 4500);
  }

  function renderSubscriptionsSection() {
    const banner = document.getElementById('trial-status-text');
    const countdownEl = document.getElementById('plans-trial-countdown');
    const meta = getSubscriptionAlertMeta(state.subscription);
    if (banner) banner.textContent = meta.message;
    if (countdownEl) {
      const c = getTrialCountdownInfo(state.subscription);
      countdownEl.textContent = c ? `${c.badgeText} • ${c.detailText}` : '';
    }
    ensureCheckoutContactInputs();
    const plansSection = document.getElementById('plans-section');
    if (!plansSection) return;
    let statusCard = document.getElementById('subscription-status-card');
    if (!statusCard) {
      statusCard = document.createElement('div');
      statusCard.id = 'subscription-status-card';
      statusCard.style.marginTop = '12px';
      plansSection.querySelector('.card')?.appendChild(statusCard);
    }
    if (!state.subscription) {
      statusCard.innerHTML = '<div style="font-size:0.78rem;color:var(--text-secondary);">LGPD: dados usados apenas para avisos de vencimento.</div>';
      return;
    }
    const sub = state.subscription;
    statusCard.innerHTML = `
      <div style="border:1px solid rgba(148,163,184,0.2);border-radius:10px;padding:10px 12px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;font-size:0.82rem;">
        <span><strong>${escapeHtml(sub.planLabel)}</strong> • Vencimento ${escapeHtml(formatDateBR(sub.expirationDate))}</span>
        <button type="button" id="erase-local-sub-btn" style="background:transparent;border:none;color:#f87171;text-decoration:underline;cursor:pointer;">Apagar dados locais</button>
      </div>
    `;
    document.getElementById('erase-local-sub-btn')?.addEventListener('click', () => {
      state.subscription = null;
      state.lastNotificationDispatch = null;
      saveState();
      renderAll();
    });
  }

  function renderAdminSubscriptionsTable() {
    const subsTbody = document.getElementById('admin-subscriptions-tbody');
    if (!subsTbody) return;
    const q = String(document.getElementById('admin-search-input')?.value || '').trim().toLowerCase();
    const subs = adminSubscriptionsCache.filter((r) => !q || `${r.name || ''} ${r.email || ''} ${r.planName || ''}`.toLowerCase().includes(q));

    subsTbody.innerHTML = subs.length
      ? subs.map((r) => `
          <tr>
            <td>${escapeHtml(r.name || '-')} <br><small style="color:var(--text-secondary);">${escapeHtml(maskEmailForUI(r.email))}</small></td>
            <td>${escapeHtml(r.planName || '-')}</td>
            <td>${escapeHtml(r.status || '-')}</td>
            <td>${escapeHtml(formatDateBR(r.expiresAt))}</td>
            <td style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="btn-secondary admin-sub-activate" data-id="${escapeHtml(r.id)}" style="padding:4px 8px;font-size:0.75rem;">Ativar</button>
              <button type="button" class="btn-secondary admin-sub-pause" data-id="${escapeHtml(r.id)}" style="padding:4px 8px;font-size:0.75rem;">Pausar</button>
              <button type="button" class="admin-sub-delete" data-id="${escapeHtml(r.id)}" title="Excluir assinante" aria-label="Excluir assinante" style="background:transparent;border:none;color:#f87171;padding:4px 6px;border-radius:6px;font-size:0.92rem;cursor:pointer;">🗑️</button>
            </td>
          </tr>
        `).join('')
      : '<tr><td colspan="5" style="color:var(--text-secondary);">Nenhum assinante encontrado.</td></tr>';

    subsTbody.querySelectorAll('.admin-sub-activate').forEach((btn) => btn.addEventListener('click', () => updateAdminSubscriptionStatus(btn.dataset.id, 'active')));
    subsTbody.querySelectorAll('.admin-sub-pause').forEach((btn) => btn.addEventListener('click', () => updateAdminSubscriptionStatus(btn.dataset.id, 'opted_out')));
    subsTbody.querySelectorAll('.admin-sub-delete').forEach((btn) => btn.addEventListener('click', () => deleteAdminSubscription(btn.dataset.id)));
  }

  async function fetchAdminDashboard() {
    const statusEl = document.getElementById('admin-auth-status');
    const auditTbody = document.getElementById('admin-audit-tbody');
    if (!isAdminRole()) return;

    const { res, data } = await fetchJsonWithTimeout('/api/subscriptions');
    if (!res.ok) {
      if (statusEl) statusEl.textContent = `${data?.error || 'Falha ao carregar painel.'} (HTTP ${res.status})`;
      return;
    }
    const s = data.summary || {};
    const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
    setTxt('admin-mrr', formatBRL(s.mrrEstimated));
    setTxt('admin-arr', formatBRL(s.arrEstimated));
    setTxt('admin-active', String(s.activeCount ?? 0));
    setTxt('admin-mix', `${s.monthlySubscribers ?? 0} / ${s.annualSubscribers ?? 0}`);
    setTxt('admin-trials', String(s.trialCount ?? 0));
    setTxt('admin-flow', `${s.joinsCount ?? 0} / ${s.exitsCount ?? 0}`);
    if (statusEl) statusEl.textContent = `Gestor autenticado (${maskEmailForUI(getSessionUser()?.email)}) • ${data.count ?? 0} registro(s)`;

    adminSubscriptionsCache = Array.isArray(data.subscriptions) ? data.subscriptions : [];
    renderAdminSubscriptionsTable();

    const audit = Array.isArray(data.audit) ? data.audit : [];
    if (auditTbody) {
      auditTbody.innerHTML = audit.length
        ? audit.slice(0, 30).map((ev) => `
            <tr>
              <td>${escapeHtml(formatDateTimeBR(ev.timestamp))}</td>
              <td>${escapeHtml(ev.type)}</td>
              <td>${escapeHtml(maskEmailForUI(ev.email))}</td>
              <td>${escapeHtml(ev.planName || '-')}</td>
              <td>${escapeHtml(ev.note || '-')}</td>
            </tr>
          `).join('')
        : '<tr><td colspan="5" style="color:var(--text-secondary);">Sem movimentação registrada.</td></tr>';
    }
  }

  async function updateAdminSubscriptionStatus(id, status) {
    if (!isAdminRole() || !id) return;
    const { res } = await fetchJsonWithTimeout(`/api/admin/subscriptions/${encodeURIComponent(id)}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status })
    });
    if (res.ok) { notifyUser('Status atualizado.', 2500); fetchAdminDashboard(); }
  }

  async function deleteAdminSubscription(id) {
    if (!isAdminRole() || !id) return;
    const { res } = await fetchJsonWithTimeout(`/api/admin/subscriptions/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.ok) { notifyUser('Assinante removido.', 2500); fetchAdminDashboard(); }
  }

  function addTransaction(tx) {
    const amount = sanitizeReceiptAmount(tx.amount);
    if (!amount) return false;
    const totalInstallments = Math.max(1, Math.min(60, parseInt(tx.totalInstallments, 10) || 1));
    const baseDate = String(tx.date || todayISO()).slice(0, 10);
    const groupId = totalInstallments > 1 ? `inst_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` : null;
    const installmentAmount = Number((amount / totalInstallments).toFixed(2));
    const normalizedType = ['income', 'expense', 'investment'].includes(tx.type) ? tx.type : 'expense';

    for (let i = 1; i <= totalInstallments; i++) {
      const isLast = i === totalInstallments;
      state.transactions.push({
        id: `tx_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
        description: String(tx.description || 'Lançamento').trim(),
        amount: isLast ? Number((amount - installmentAmount * (totalInstallments - 1)).toFixed(2)) : installmentAmount,
        date: totalInstallments > 1 ? addMonthsISO(baseDate, i - 1) : baseDate,
        type: normalizedType,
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
    if (sectionId === 'admin-section' && !isAdminRole()) sectionId = 'dashboard-section';
    document.querySelectorAll('.app-section').forEach((sec) => { sec.style.display = sec.id === sectionId ? 'flex' : 'none'; });
    document.querySelectorAll('.nav-item').forEach((btn) => btn.classList.toggle('active', btn.dataset.section === sectionId));
    if (sectionId === 'plans-section') renderSubscriptionsSection();
    else if (sectionId === 'admin-section') fetchAdminDashboard();
  }

  function syncAuthScreens() {
    const authenticated = Boolean(getSessionUser());
    const authScreen = document.getElementById('auth-screen');
    const appScreen = document.getElementById('app-screen');
    if (authScreen) authScreen.style.display = authenticated ? 'none' : 'flex';
    if (appScreen) appScreen.style.display = authenticated ? 'flex' : 'none';
    syncAdminNavVisibility();
  }

  function renderAll() {
    syncAuthScreens();
    renderSidebarPlanBadge();
    renderDashboard();
    renderTransactions();
    renderInstallments();
    renderGoals();
    renderSubscriptionsSection();
  }

  function bindEvents() {
    document.getElementById('login-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = String(document.getElementById('login-email')?.value || '').trim().toLowerCase();
      const password = String(document.getElementById('login-password')?.value || '');
      const errEl = document.getElementById('login-error');
      if (errEl) { errEl.style.display = 'none'; errEl.textContent = ''; }

      const { res, data } = await fetchJsonWithTimeout('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      if (!res.ok || !data?.user) {
        if (errEl) { errEl.textContent = data?.error || 'Não foi possível entrar.'; errEl.style.display = 'block'; }
        return;
      }
      setSessionUser(data.user);
      Object.assign(state, loadState());
      switchSection('dashboard-section');
      renderAll();
      if (isAdminRole()) fetchAdminDashboard();
      notifyUser(data.user.role === 'admin' ? 'Sessão de gestor iniciada.' : 'Sessão iniciada.', 2500);
    });

    document.querySelectorAll('.nav-item[data-section]').forEach((btn) => btn.addEventListener('click', () => switchSection(btn.dataset.section)));
    document.querySelectorAll('.revenue-period-btn[data-period]').forEach((btn) => btn.addEventListener('click', () => {
      state.revenuePeriod = btn.dataset.period || 'all';
      saveState();
      renderDashboard();
    }));

    document.getElementById('home-sub-action-btn')?.addEventListener('click', () => switchSection('plans-section'));
    document.getElementById('toggle-balance-btn')?.addEventListener('click', () => { state.hideBalance = !state.hideBalance; saveState(); renderAll(); });

    document.getElementById('logout-btn')?.addEventListener('click', async () => {
      await fetchJsonWithTimeout('/api/auth/logout', { method: 'POST' }).catch(() => {});
      setSessionUser(null);
      state.subscription = null;
      state.lastNotificationDispatch = null;
      adminSubscriptionsCache = [];
      syncAuthScreens();
      notifyUser('Sessão encerrada.', 2500);
    });

    document.getElementById('open-checkout-btn')?.addEventListener('click', () => {
      const el = document.getElementById('checkout-panel');
      if (el) { el.style.display = 'block'; el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
    });
    document.getElementById('select-pix-btn')?.addEventListener('click', () => {
      document.getElementById('pix-payment-box').style.display = 'block';
      document.getElementById('card-payment-box').style.display = 'none';
    });
    document.getElementById('select-card-btn')?.addEventListener('click', () => {
      document.getElementById('card-payment-box').style.display = 'block';
      document.getElementById('pix-payment-box').style.display = 'none';
    });

    document.getElementById('admin-refresh-btn')?.addEventListener('click', fetchAdminDashboard);
    document.getElementById('admin-search-input')?.addEventListener('input', renderAdminSubscriptionsTable);
    document.getElementById('admin-export-csv-btn')?.addEventListener('click', async () => {
      const res = await fetch('/api/admin/subscriptions/export.csv', { credentials: 'include' });
      if (!res.ok) { notifyUser('Falha ao exportar CSV.', 3000); return; }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'assinantes-meu-financeiro.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    document.getElementById('admin-check-alerts-btn')?.addEventListener('click', async () => {
      const { res, data } = await fetchJsonWithTimeout('/api/subscriptions/check-alerts', { method: 'POST' });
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
      if (ok) { txForm.reset(); if (dateInput) dateInput.value = todayISO(); notifyUser('Lançamento adicionado!', 2500); }
      else notifyUser('Informe um valor válido.', 2500);
    });

    document.getElementById('filter-search-text')?.addEventListener('input', (e) => { state.filterSearch = e.target.value || ''; saveState(); renderTransactions(); });
    document.getElementById('filter-type-select')?.addEventListener('change', (e) => { state.filterType = e.target.value || ''; saveState(); renderTransactions(); });
    document.getElementById('filter-start-date')?.addEventListener('change', (e) => { state.filterStartDate = e.target.value || ''; saveState(); renderTransactions(); });
    document.getElementById('filter-end-date')?.addEventListener('change', (e) => { state.filterEndDate = e.target.value || ''; saveState(); renderTransactions(); });
    document.getElementById('clear-filter-btn')?.addEventListener('click', () => {
      state.filterSearch = ''; state.filterType = ''; state.filterStartDate = ''; state.filterEndDate = '';
      ['filter-search-text', 'filter-type-select', 'filter-start-date', 'filter-end-date'].forEach((id) => { const el = document.getElementById(id); if (el) el.value = ''; });
      saveState();
      renderTransactions();
    });

    document.getElementById('export-tx-csv-btn')?.addEventListener('click', () => {
      const rows = getFilteredTransactions().map((tx) => [tx.date, tx.description, tx.category, tx.type, tx.amount, tx.isPaid ? 'Pago' : 'Pendente']);
      downloadCsv('lancamentos-meu-financeiro.csv', ['Data', 'Descricao', 'Categoria', 'Tipo', 'Valor', 'Status'], rows);
    });
    document.getElementById('print-report-btn')?.addEventListener('click', () => window.print());

    document.getElementById('goal-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const titleEl = document.getElementById('goal-title');
      const targetEl = document.getElementById('goal-target');
      const name = String(titleEl?.value || '').trim();
      const targetAmount = Math.max(0, parseCurrencyInput(targetEl?.value) || 0);
      if (!name) return;
      state.goals.push({ id: `goal_${Date.now()}`, name, targetAmount, savedAmount: 0, linkMode: 'manual' });
      titleEl.value = ''; targetEl.value = '';
      saveState();
      renderGoals();
      notifyUser(`Meta "${name}" salva!`, 2500);
    });

    document.getElementById('start-trial-7d-btn')?.addEventListener('click', () => activatePlanFlow('trial_7d', 'trial'));
    document.getElementById('copy-pix-btn')?.addEventListener('click', async () => {
      const key = document.getElementById('pix-key-input')?.value || '';
      try { if (navigator.clipboard && key) await navigator.clipboard.writeText(key); } catch (_) {}
      activatePlanFlow(getSelectedHtmlPlanKey(), 'pix', { pendingConfirmation: true });
    });
    document.getElementById('confirm-card-btn')?.addEventListener('click', () => activatePlanFlow(getSelectedHtmlPlanKey(), 'card'));

    document.getElementById('start-record-btn')?.addEventListener('click', () => {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) {
        setVoiceWaveActive(false);
        notifyUser('Reconhecimento de voz não suportado neste navegador.', 3500);
        return;
      }
      if (state.isRecording && activeRecognition) {
        activeRecognition.stop();
        return;
      }
      activeRecognition = new SR();
      activeRecognition.lang = 'pt-BR';
      activeRecognition.interimResults = false;
      activeRecognition.maxAlternatives = 3;
      activeRecognition.onstart = () => {
        setVoiceWaveActive(true);
        notifyUser('Ouvindo...', 0);
      };
      activeRecognition.onaudiostart = () => { setVoiceWaveActive(true); };
      activeRecognition.onresult = (ev) => {
        const resultItem = ev.results?.[0];
        const alternatives = [];
        if (resultItem) {
          for (let i = 0; i < resultItem.length; i++) {
            const txt = resultItem[i]?.transcript;
            if (txt) alternatives.push(txt);
          }
        }
        const transcript = alternatives[0] || '';
        const parsed = parseVoiceTransaction(alternatives.length ? alternatives : transcript);
        const labelTipo = parsed.type === 'income' ? 'Entrada' : parsed.type === 'investment' ? 'Investimento' : 'Saída';
        const transcriptEl = document.getElementById('voice-transcript');
        const resultBox = document.getElementById('voice-result');
        if (transcriptEl && resultBox && transcript) {
          transcriptEl.textContent = `${labelTipo}: ${transcript}`;
          resultBox.style.display = 'block';
        }
        if (parsed.amount) {
          addTransaction({
            description: parsed.description,
            amount: parsed.amount,
            date: todayISO(),
            type: parsed.type,
            category: parsed.category
          });
          notifyUser(`Lançado por voz (${labelTipo}): ${formatBRL(parsed.amount)}`, 3500);
        } else {
          notifyUser(`Ouvi "${transcript}", mas não identifiquei valor.`, 3500);
        }
      };
      activeRecognition.onerror = () => {
        setVoiceWaveActive(false);
        const statusEl = document.getElementById('voice-status');
        if (statusEl) statusEl.textContent = 'Falha ao capturar voz. Tente novamente.';
      };
      activeRecognition.onend = () => {
        setVoiceWaveActive(false);
        activeRecognition = null;
        const statusEl = document.getElementById('voice-status');
        if (statusEl) statusEl.textContent = 'Microfone pronto.';
      };
      try {
        activeRecognition.start();
      } catch (_) {
        setVoiceWaveActive(false);
        notifyUser('Não foi possível iniciar o microfone.', 3000);
      }
    });

    const fileNameEl = document.getElementById('receipt-file-name');
    const cameraInput = document.getElementById('receipt-camera-input');
    const fileInput = document.getElementById('receipt-file-input');

    const handleReceiptSelection = async (file, originLabel) => {
      if (!file) return;
      if (fileNameEl) fileNameEl.textContent = `${originLabel}: ${file.name || 'arquivo'}`;
      if (originLabel === 'Câmera' && fileInput && typeof DataTransfer !== 'undefined') {
        try {
          const dt = new DataTransfer();
          dt.items.add(file);
          fileInput.files = dt.files;
        } catch (_) {}
      }
      await runReceiptOcr(file);
    };

    document.getElementById('take-receipt-photo-btn')?.addEventListener('click', () => {
      cameraInput?.click();
    });

    cameraInput?.addEventListener('change', async (e) => {
      const file = e.target?.files?.[0];
      await handleReceiptSelection(file, 'Câmera');
      e.target.value = '';
    });

    fileInput?.addEventListener('change', async (e) => {
      const file = e.target?.files?.[0];
      await handleReceiptSelection(file, 'Arquivo');
    });

    document.getElementById('scan-receipt-btn')?.addEventListener('click', async () => {
      const file = fileInput?.files?.[0] || cameraInput?.files?.[0];
      await runReceiptOcr(file);
    });
  }

  async function init() {
    bindEvents();
    const { res, data } = await fetchJsonWithTimeout('/api/auth/session').catch(() => ({ res: { ok: false }, data: {} }));
    if (res.ok && data?.authenticated && data?.user) {
      setSessionUser(data.user);
      Object.assign(state, loadState());
    } else {
      setSessionUser(null);
    }
    renderAll();
    if (isAdminRole()) fetchAdminDashboard();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();