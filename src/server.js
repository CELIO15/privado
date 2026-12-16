const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const Tesseract = require('tesseract.js');

let sharp = null;
try {
  sharp = require('sharp');
} catch (_) {
  // Opcional: se "sharp" não estiver instalado, segue com o buffer original
}

let nodemailer = null;
try {
  nodemailer = require('nodemailer');
} catch (_) {
  // Opcional: se "nodemailer" não estiver instalado, usa webhook HTTP ou fila local
}

const projectRoot = process.cwd();
const dataDir = path.join(projectRoot, 'data');
const subscriptionsFilePath = path.join(dataDir, 'subscriptions.json');
const alertsFilePath = path.join(dataDir, 'subscription-alerts.json');

function tryRequireRoute(routeFile) {
  const cleanRoute = routeFile.replace(/^\.?\//, '');
  const candidates = [
    path.join(__dirname, cleanRoute),
    path.join(projectRoot, cleanRoute),
    path.join(projectRoot, 'src', cleanRoute)
  ];

  const resolvedPath = candidates.find((candidate) => fs.existsSync(candidate)) || candidates[0];

  try {
    return require(resolvedPath);
  } catch (err) {
    if (err.code === 'MODULE_NOT_FOUND') {
      console.warn(`Aviso: rota "${resolvedPath}" ainda não encontrada, ignorando por enquanto.`);
      return null;
    }
    console.error(`Erro ao carregar rota "${resolvedPath}":`, err);
    throw err;
  }
}

const userRoutes = tryRequireRoute('routes/userRoutes');
const transactionRoutes = tryRequireRoute('routes/transactionRoutes');
const planRoutes = tryRequireRoute('routes/planRoutes');
const subscriptionRoutes = tryRequireRoute('routes/subscriptionRoutes');

const app = express();
const PORT = process.env.PORT || 3000;

const frontendCandidates = [
  path.join(projectRoot, 'frontend'),
  path.join(__dirname, 'frontend'),
  path.join(projectRoot, '..', 'frontend')
];
const frontendDir = frontendCandidates.find((dir) => fs.existsSync(dir)) || frontendCandidates[0];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }
});

const memoryTransactions = [];
const ALERT_THRESHOLD_DAYS = 3;
const CHECK_INTERVAL_MS = 60 * 60 * 1000; // Verifica a cada 1 hora

function ensureDataDir() {
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
}

function readJsonArraySafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn(`Aviso ao ler ${filePath}:`, err.message);
    return [];
  }
}

function writeJsonArraySafe(filePath, items) {
  try {
    ensureDataDir();
    fs.writeFileSync(filePath, JSON.stringify(items, null, 2), 'utf8');
  } catch (err) {
    console.warn(`Aviso ao salvar ${filePath}:`, err.message);
  }
}

const memorySubscriptions = readJsonArraySafe(subscriptionsFilePath);
const subscriptionAlerts = readJsonArraySafe(alertsFilePath);

function persistSubscriptionsState() {
  writeJsonArraySafe(subscriptionsFilePath, memorySubscriptions);
  writeJsonArraySafe(alertsFilePath, subscriptionAlerts.slice(0, 200));
}

// Worker persistente do Tesseract para evitar recarregar modelo a cada requisição
let ocrWorkerPromise = null;
let ocrQueue = Promise.resolve();

function getOcrWorker() {
  if (!ocrWorkerPromise) {
    ocrWorkerPromise = (async () => {
      const worker = await Tesseract.createWorker('por', 1, {
        logger: () => {}
      });
      return worker;
    })().catch((err) => {
      ocrWorkerPromise = null;
      throw err;
    });
  }
  return ocrWorkerPromise;
}

function runSerializedOcr(taskFn) {
  const nextTask = ocrQueue.then(taskFn, taskFn);
  ocrQueue = nextTask.catch(() => {});
  return nextTask;
}

async function optimizeImageForOcr(buffer) {
  if (!sharp) return buffer;
  try {
    return await sharp(buffer)
      .rotate()
      .resize({ width: 1600, withoutEnlargement: true })
      .grayscale()
      .normalize()
      .png({ compressionLevel: 6 })
      .toBuffer();
  } catch (_) {
    return buffer;
  }
}

function setNoCacheHeaders(res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
}

function extractAmountFromText(text) {
  if (!text) return null;
  const matches = [...text.matchAll(/(?:R\$\s*)?(\d{1,3}(?:[.\s]\d{3})*,\d{2}|\d+\.\d{2})/g)];
  if (!matches.length) return null;

  const numbers = matches
    .map((m) => {
      const raw = m[1].replace(/\s/g, '');
      const normalized = raw.includes(',') && raw.includes('.')
        ? raw.replace(/\./g, '').replace(',', '.')
        : raw.includes(',')
          ? raw.replace(',', '.')
          : raw;
      return Number(normalized);
    })
    .filter((n) => Number.isFinite(n) && n > 0);

  if (!numbers.length) return null;
  return Math.max(...numbers);
}

function extractDateFromText(text) {
  if (!text) return null;
  const brMatch = text.match(/\b(\d{2})[\/\-](\d{2})[\/\-](\d{4})\b/);
  if (brMatch) {
    const [, day, month, year] = brMatch;
    return `${year}-${month}-${day}`;
  }
  const isoMatch = text.match(/\b(\d{4})[\/\-](\d{2})[\/\-](\d{2})\b/);
  if (isoMatch) {
    const [, year, month, day] = isoMatch;
    return `${year}-${month}-${day}`;
  }
  return null;
}

function extractInstallmentInfoFromText(text) {
  if (!text) {
    return {
      isInstallment: false,
      installmentCount: 1,
      currentInstallment: 1
    };
  }

  // Exemplos: "01/10", "parcela 2 de 10", "parc 10x", "10x sem juros", "em 10 parcelas"
  const fractionMatch = text.match(/\b(?:parc(?:ela)?\.?\s*)?(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})\b/i);
  if (fractionMatch) {
    const current = Number(fractionMatch[1]);
    const total = Number(fractionMatch[2]);
    if (total >= 2 && total <= 60 && current >= 1 && current <= total) {
      return {
        isInstallment: true,
        installmentCount: total,
        currentInstallment: current
      };
    }
  }

  const multiplierMatch = text.match(/\b(\d{1,2})\s*x\b/i);
  if (multiplierMatch) {
    const total = Number(multiplierMatch[1]);
    if (total >= 2 && total <= 60) {
      return {
        isInstallment: true,
        installmentCount: total,
        currentInstallment: 1
      };
    }
  }

  const wordMatch = text.match(/\b(\d{1,2})\s*(?:parcelas?|vezes)\b/i);
  if (wordMatch) {
    const total = Number(wordMatch[1]);
    if (total >= 2 && total <= 60) {
      return {
        isInstallment: true,
        installmentCount: total,
        currentInstallment: 1
      };
    }
  }

  return {
    isInstallment: false,
    installmentCount: 1,
    currentInstallment: 1
  };
}

function addMonthsToIsoDate(isoDate, monthsToAdd) {
  const parts = String(isoDate || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return new Date().toISOString().split('T')[0];
  }
  const [year, month, day] = parts;
  const targetMonthIndex = (month - 1) + monthsToAdd;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
  const lastDayOfMonth = new Date(targetYear, normalizedMonth + 1, 0).getDate();
  const safeDay = Math.min(day, lastDayOfMonth);

  const mm = String(normalizedMonth + 1).padStart(2, '0');
  const dd = String(safeDay).padStart(2, '0');
  return `${targetYear}-${mm}-${dd}`;
}

function addDaysToIsoDate(isoDate, daysToAdd) {
  const base = isoDate ? new Date(`${isoDate}T12:00:00Z`) : new Date();
  if (Number.isNaN(base.getTime())) {
    return new Date().toISOString().split('T')[0];
  }
  base.setUTCDate(base.getUTCDate() + Number(daysToAdd || 0));
  return base.toISOString().split('T')[0];
}

function diffDaysFromToday(isoDate) {
  const target = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const targetDay = new Date(target.getFullYear(), target.getMonth(), target.getDate());
  return Math.round((targetDay.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email));
}

function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }
  return digits;
}

function isValidPhone(phone) {
  const digits = normalizePhone(phone);
  return digits.length >= 12 && digits.length <= 15;
}

function validateCheckoutPayload(payload) {
  const errors = [];
  const rawName = String(payload?.subscriberName || payload?.name || payload?.fullName || '').trim();
  const email = normalizeEmail(payload?.subscriberEmail || payload?.email);
  const phoneDigits = normalizePhone(payload?.subscriberPhone || payload?.phone || payload?.whatsapp);

  const subscriberName = rawName || (email ? email.split('@')[0] : 'Assinante');

  if (!isValidEmail(email)) {
    errors.push('E-mail válido é obrigatório para comunicações e conformidade com a LGPD.');
  }
  if (!isValidPhone(phoneDigits)) {
    errors.push('Número de telefone/WhatsApp válido (com DDD) é obrigatório para alertas e conformidade com a LGPD.');
  }

  return {
    valid: errors.length === 0,
    errors,
    subscriberName,
    email,
    phone: phoneDigits
  };
}

function createSubscriptionRecord(payload) {
  const nowIso = new Date().toISOString().split('T')[0];
  const checkoutMode = String(payload?.mode || payload?.checkoutType || payload?.plan || '').toLowerCase();
  const isTrial =
    payload?.isTrial !== undefined
      ? Boolean(payload.isTrial)
      : checkoutMode.includes('trial') || checkoutMode.includes('teste') || checkoutMode.includes('7');

  const trialDays = isTrial ? (Number(payload?.trialDays) > 0 ? Number(payload.trialDays) : 7) : 0;
  const startDate = payload?.startDate || nowIso;
  const expiresAt =
    payload?.expiresAt ||
    payload?.expirationDate ||
    (isTrial ? addDaysToIsoDate(startDate, trialDays) : addMonthsToIsoDate(startDate, 1));

  return {
    id: payload?.id || `sub_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    subscriberName: String(payload?.subscriberName || payload?.name || 'Assinante').trim(),
    subscriberEmail: normalizeEmail(payload?.subscriberEmail || payload?.email) || null,
    subscriberPhone: normalizePhone(payload?.subscriberPhone || payload?.phone || payload?.whatsapp) || null,
    planName: payload?.planName || (isTrial ? `Teste Gratuito (${trialDays} dias)` : 'Assinatura Mensal'),
    checkoutType: isTrial ? 'trial_7_days' : 'subscription_upgrade',
    isTrial,
    trialDays,
    status: payload?.status || 'active',
    startDate,
    expiresAt,
    lgpdConsent: {
      accepted: payload?.lgpdConsent !== false,
      purpose:
        payload?.lgpdPurpose ||
        'Envio de avisos formais sobre vencimento do período de teste ou assinatura contratada.',
      channels: ['email', 'whatsapp'],
      recordedAt: payload?.consentTimestamp || new Date().toISOString()
    },
    lastAlertSentAt: payload?.lastAlertSentAt || null,
    lastAlertDaysLeft: payload?.lastAlertDaysLeft ?? null
  };
}

function buildFormalAlertMessages(sub, daysLeft) {
  const tipoPrazo = sub.isTrial ? `período de teste de ${sub.trialDays} dias` : `assinatura (${sub.planName})`;
  let situacaoPrazo = `vence em ${daysLeft} dia(s) (${sub.expiresAt})`;
  if (daysLeft === 0) {
    situacaoPrazo = `vence HOJE (${sub.expiresAt})`;
  } else if (daysLeft < 0) {
    situacaoPrazo = `venceu há ${Math.abs(daysLeft)} dia(s) (${sub.expiresAt})`;
  }

  const whatsappText =
    `Olá, ${sub.subscriberName}. Este é um aviso formal sobre o seu ${tipoPrazo}: ele ${situacaoPrazo}. ` +
    `Caso deseje continuar sem interrupções, acesse sua conta para gerenciar seu plano. ` +
    `(Comunicação realizada conforme consentimento registrado na LGPD para gestão do seu plano.)`;

  const emailSubject = `Aviso de vencimento — ${sub.planName} (${sub.expiresAt})`;
  const emailText =
    `Prezado(a) ${sub.subscriberName},\n\n` +
    `Informamos que o seu ${tipoPrazo} ${situacaoPrazo}.\n` +
    `Para evitar a suspensão ou alteração do acesso, verifique as opções de renovação ou upgrade em sua conta.\n\n` +
    `Finalidade do contato (LGPD): Notificação operacional sobre o prazo do seu teste ou assinatura.\n` +
    `Atenciosamente,\nEquipe de Assinaturas`;

  return { whatsappText, emailSubject, emailText };
}

async function dispatchExternalNotifications(sub, messages) {
  const results = {
    whatsapp: { status: 'queued', channel: 'whatsapp', recipient: sub.subscriberPhone },
    email: { status: 'queued', channel: 'email', recipient: sub.subscriberEmail }
  };

  if (process.env.WHATSAPP_WEBHOOK_URL && sub.subscriberPhone) {
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (process.env.WHATSAPP_API_TOKEN) {
        headers.Authorization = `Bearer ${process.env.WHATSAPP_API_TOKEN}`;
      }
      const resp = await fetch(process.env.WHATSAPP_WEBHOOK_URL, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          phone: sub.subscriberPhone,
          message: messages.whatsappText,
          subscriptionId: sub.id,
          lgpdPurpose: sub.lgpdConsent?.purpose
        })
      });
      results.whatsapp.status = resp.ok ? 'sent' : `failed_${resp.status}`;
    } catch (err) {
      results.whatsapp.status = `error: ${err.message}`;
    }
  }

  if (process.env.EMAIL_WEBHOOK_URL && sub.subscriberEmail) {
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (process.env.EMAIL_API_TOKEN) {
        headers.Authorization = `Bearer ${process.env.EMAIL_API_TOKEN}`;
      }
      const resp = await fetch(process.env.EMAIL_WEBHOOK_URL, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          to: sub.subscriberEmail,
          subject: messages.emailSubject,
          text: messages.emailText,
          subscriptionId: sub.id,
          lgpdPurpose: sub.lgpdConsent?.purpose
        })
      });
      results.email.status = resp.ok ? 'sent' : `failed_${resp.status}`;
    } catch (err) {
      results.email.status = `error: ${err.message}`;
    }
  } else if (nodemailer && process.env.SMTP_HOST && sub.subscriberEmail) {
    try {
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_SECURE === 'true',
        auth: process.env.SMTP_USER
          ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
          : undefined
      });
      await transporter.sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER || 'no-reply@localhost',
        to: sub.subscriberEmail,
        subject: messages.emailSubject,
        text: messages.emailText
      });
      results.email.status = 'sent';
    } catch (err) {
      results.email.status = `error: ${err.message}`;
    }
  }

  return results;
}

async function checkExpiringSubscriptions() {
  const triggeredAlerts = [];
  const todayIso = new Date().toISOString().split('T')[0];
  let mutated = false;

  for (const sub of memorySubscriptions) {
    if (!sub || sub.status === 'cancelled' || sub.status === 'canceled') continue;
    const daysLeft = diffDaysFromToday(sub.expiresAt);
    if (daysLeft === null) continue;

    if (daysLeft <= ALERT_THRESHOLD_DAYS) {
      const alreadyAlertedTodayForSameDay =
        sub.lastAlertSentAt === todayIso && sub.lastAlertDaysLeft === daysLeft;

      if (!alreadyAlertedTodayForSameDay) {
        const messages = buildFormalAlertMessages(sub, daysLeft);
        const delivery = await dispatchExternalNotifications(sub, messages);

        const alertEntry = {
          id: `alert_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          subscriptionId: sub.id,
          subscriberName: sub.subscriberName,
          subscriberEmail: sub.subscriberEmail,
          subscriberPhone: sub.subscriberPhone,
          planName: sub.planName,
          isTrial: sub.isTrial,
          expiresAt: sub.expiresAt,
          daysLeft,
          lgpdConsent: sub.lgpdConsent,
          messages,
          delivery,
          message: messages.whatsappText,
          createdAt: new Date().toISOString()
        };

        console.warn(`[SUBSCRIPTION ALERT] ${messages.whatsappText}`);
        subscriptionAlerts.unshift(alertEntry);
        if (subscriptionAlerts.length > 200) {
          subscriptionAlerts.length = 200;
        }
        triggeredAlerts.push(alertEntry);

        sub.lastAlertSentAt = todayIso;
        sub.lastAlertDaysLeft = daysLeft;
        if (daysLeft < 0) sub.status = 'expired';
        mutated = true;
      }
    }
  }

  if (mutated) {
    persistSubscriptionsState();
  }

  return triggeredAlerts;
}

function buildInstallmentsSchedule({ baseDescription, totalAmount, baseDate, count, startIndex = 1, type, category }) {
  const safeCount = Math.max(1, Number(count) || 1);
  const totalCents = Math.round((Number(totalAmount) || 0) * 100);
  const baseCents = Math.floor(totalCents / safeCount);
  const remainderCents = totalCents - (baseCents * safeCount);

  const installments = [];
  for (let i = 0; i < safeCount; i += 1) {
    const installmentNumber = i + 1;
    const centsForThis = i === safeCount - 1 ? baseCents + remainderCents : baseCents;
    const installmentAmount = Number((centsForThis / 100).toFixed(2));
    const dueDate = addMonthsToIsoDate(baseDate, i);

    installments.push({
      installmentNumber,
      totalInstallments: safeCount,
      label: `${installmentNumber}/${safeCount}`,
      description: safeCount > 1 ? `${baseDescription} (${installmentNumber}/${safeCount})` : baseDescription,
      amount: installmentAmount,
      date: dueDate,
      type,
      category,
      isCurrent: installmentNumber === startIndex
    });
  }

  return {
    installments,
    installmentAmount: installments[0]?.amount ?? 0
  };
}

function cleanNoiseLine(line) {
  return line
    .replace(/[|_*~`^<>\\]+/g, ' ')
    .replace(/\b(?:cnpj|cpf|ie|im|nf-?e|sat|cupom|fiscal|extrato|comprovante|pix|ted|doc|valor|total|troco|data|hora|pagamento|agencia|agência|conta|autenticacao|autenticação)\b[:.\-#]*\s*/gi, '')
    .replace(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, '')
    .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function inferPurchaseTypeAndCategory(text) {
  const lower = (text || '').toLowerCase();

  const rules = [
    { label: 'Compra de ração', category: 'Pets', keywords: ['racao', 'ração', 'pet', 'veterinar', 'coleira', 'areia gato', 'sache', 'sachê'] },
    { label: 'Compra de mercado', category: 'Alimentação', keywords: ['mercado', 'supermercado', 'atacad', 'hortifruti', 'sacolao', 'sacolão', 'padaria', 'acougue', 'açougue', 'frios'] },
    { label: 'Farmácia', category: 'Saúde', keywords: ['farmacia', 'farmácia', 'drogaria', 'medicament', 'remedio', 'remédio'] },
    { label: 'Combustível', category: 'Transporte', keywords: ['posto', 'combustivel', 'combustível', 'gasolina', 'etanol', 'diesel', 'gnv'] },
    { label: 'Refeição / Delivery', category: 'Alimentação', keywords: ['restaurante', 'lanchonete', 'pizzaria', 'hamburguer', 'cafeteria', 'ifood', 'rappi', 'refeicao', 'refeição'] },
    { label: 'Transporte / App', category: 'Transporte', keywords: ['uber', '99', 'estacionamento', 'pedagio', 'pedágio', 'passagem', 'onibus', 'ônibus', 'metro', 'metrô'] },
    { label: 'Conta de consumo', category: 'Moradia', keywords: ['energia', 'luz', 'agua', 'água', 'saneamento', 'internet', 'telefone', 'vivo', 'claro', 'tim', 'oi'] }
  ];

  for (const rule of rules) {
    if (rule.keywords.some((kw) => lower.includes(kw))) {
      return { label: rule.label, category: rule.category };
    }
  }

  return { label: null, category: 'Outros' };
}

function extractDescriptionFromText(text, fallbackName) {
  const inferred = inferPurchaseTypeAndCategory(text);

  if (!text) {
    return inferred.label || (fallbackName ? fallbackName.replace(/\.[^.]+$/, '') : 'Comprovante');
  }

  const candidates = text
    .split(/\r?\n/)
    .map(cleanNoiseLine)
    .filter((line) => {
      if (line.length < 3 || line.length > 60) return false;
      const letters = (line.match(/[A-Za-zÀ-ÿ]/g) || []).length;
      const digits = (line.match(/\d/g) || []).length;
      const symbols = (line.match(/[^A-Za-zÀ-ÿ0-9\s\-&/.,]/g) || []).length;
      if (letters < 3) return false;
      if (digits > letters) return false;
      if (symbols > 2) return false;
      return true;
    });

  const merchantLine = candidates[0] || null;

  if (inferred.label && merchantLine) {
    return `${merchantLine} - ${inferred.label}`;
  }
  if (inferred.label) {
    return inferred.label;
  }
  if (merchantLine) {
    return merchantLine;
  }

  return fallbackName ? fallbackName.replace(/\.[^.]+$/, '') : 'Comprovante';
}

function createTransactionRecord(payload, offsetIndex = 0) {
  return {
    id: Date.now() + offsetIndex,
    description: payload?.description || 'Lançamento',
    amount: Number(payload?.amount) || 0,
    date: payload?.date || new Date().toISOString().split('T')[0],
    type: payload?.type || 'expense',
    category: payload?.category || 'Outros',
    isInstallment: Boolean(payload?.isInstallment),
    installmentNumber: payload?.installmentNumber ?? null,
    totalInstallments: payload?.totalInstallments ?? null
  };
}

app.use(cors());
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

app.get('/favicon.ico', (req, res) => {
  res.status(204).end();
});

app.use(
  express.static(frontendDir, {
    etag: false,
    lastModified: false,
    maxAge: 0,
    setHeaders: (res) => {
      setNoCacheHeaders(res);
    }
  })
);

if (userRoutes) app.use('/api/users', userRoutes);
if (transactionRoutes) app.use('/api/transactions', transactionRoutes);
if (planRoutes) app.use('/api/plans', planRoutes);
if (subscriptionRoutes) app.use('/api/subscriptions', subscriptionRoutes);

async function handleCheckoutOrSubscriptionCreate(req, res) {
  const check = validateCheckoutPayload(req.body);
  if (!check.valid) {
    return res.status(400).json({
      ok: false,
      error: 'Dados obrigatórios para checkout e conformidade com a LGPD estão incompletos ou inválidos.',
      details: check.errors
    });
  }

  const record = createSubscriptionRecord({
    ...req.body,
    subscriberName: check.subscriberName,
    subscriberEmail: check.email,
    subscriberPhone: check.phone
  });

  memorySubscriptions.unshift(record);
  persistSubscriptionsState();

  const alerts = await checkExpiringSubscriptions();

  return res.status(201).json({
    ok: true,
    subscription: {
      ...record,
      daysLeft: diffDaysFromToday(record.expiresAt),
      expiringSoon: (diffDaysFromToday(record.expiresAt) ?? 999) <= ALERT_THRESHOLD_DAYS
    },
    alerts
  });
}

app.get('/api/subscriptions', async (req, res, next) => {
  if (subscriptionRoutes) return next();
  const alerts = await checkExpiringSubscriptions();
  const enriched = memorySubscriptions.map((sub) => ({
    ...sub,
    daysLeft: diffDaysFromToday(sub.expiresAt),
    expiringSoon: (diffDaysFromToday(sub.expiresAt) ?? 999) <= ALERT_THRESHOLD_DAYS
  }));
  return res.json({ ok: true, subscriptions: enriched, newAlerts: alerts });
});

app.post('/api/subscriptions', (req, res, next) => {
  if (subscriptionRoutes) return next();
  return handleCheckoutOrSubscriptionCreate(req, res);
});

app.post('/api/subscriptions/checkout', (req, res) => {
  return handleCheckoutOrSubscriptionCreate(req, res);
});

app.post('/api/checkout', (req, res) => {
  return handleCheckoutOrSubscriptionCreate(req, res);
});

app.post('/api/subscriptions/trial', (req, res) => {
  return handleCheckoutOrSubscriptionCreate(
    { ...req.body, isTrial: true, trialDays: req.body?.trialDays || 7 },
    res
  );
});

app.post('/api/subscriptions/upgrade', (req, res) => {
  return handleCheckoutOrSubscriptionCreate(
    { ...req.body, isTrial: false, checkoutType: 'subscription_upgrade' },
    res
  );
});

app.get('/api/subscriptions/alerts', async (req, res) => {
  const newAlerts = await checkExpiringSubscriptions();
  return res.json({
    ok: true,
    thresholdDays: ALERT_THRESHOLD_DAYS,
    alerts: subscriptionAlerts,
    triggeredNow: newAlerts
  });
});

app.get('/api/transactions', (req, res, next) => {
  if (transactionRoutes) return next();
  return res.json(memoryTransactions);
});

app.post('/api/transactions', (req, res, next) => {
  if (transactionRoutes) return next();
  const item = createTransactionRecord(req.body);
  memoryTransactions.unshift(item);
  return res.status(201).json({ ok: true, data: item });
});

app.delete('/api/transactions/:id', (req, res, next) => {
  if (transactionRoutes) return next();
  const idx = memoryTransactions.findIndex((t) => String(t.id) === String(req.params.id));
  if (idx === -1) {
    return res.status(404).json({ ok: false, error: 'Lançamento não encontrado.' });
  }
  memoryTransactions.splice(idx, 1);
  return res.json({ ok: true, deletedId: req.params.id });
});

function resolveUploadedFile(req) {
  if (req.file) return req.file;
  if (Array.isArray(req.files) && req.files.length > 0) {
    return (
      req.files.find((f) => ['receipt', 'file', 'image', 'document'].includes(f.fieldname)) ||
      req.files[0]
    );
  }
  return null;
}

async function handleReceiptScan(req, res) {
  const uploadedFile = resolveUploadedFile(req);

  if (!uploadedFile) {
    return res.status(400).json({ ok: false, error: 'Nenhum arquivo de comprovante foi enviado.' });
  }

  try {
    let rawText = '';
    if (uploadedFile.mimetype && uploadedFile.mimetype.startsWith('image/')) {
      const preparedBuffer = await optimizeImageForOcr(uploadedFile.buffer);
      const { data } = await runSerializedOcr(async () => {
        const worker = await getOcrWorker();
        return worker.recognize(preparedBuffer);
      });
      rawText = (data?.text || '').trim();
    }

    const detectedAmount = extractAmountFromText(rawText) ?? 0;
    const date = extractDateFromText(rawText) || new Date().toISOString().split('T')[0];
    const description = extractDescriptionFromText(rawText, uploadedFile.originalname);
    const { category } = inferPurchaseTypeAndCategory(rawText);
    const type = req.body?.type || 'expense';

    const requestedInstallments = Number(req.body?.installments || req.body?.installmentCount || 0);
    const installmentInfo = requestedInstallments >= 2 && requestedInstallments <= 60
      ? {
          isInstallment: true,
          installmentCount: requestedInstallments,
          currentInstallment: 1
        }
      : extractInstallmentInfoFromText(rawText);

    const { installments, installmentAmount } = buildInstallmentsSchedule({
      baseDescription: description,
      totalAmount: detectedAmount,
      baseDate: date,
      count: installmentInfo.installmentCount,
      startIndex: installmentInfo.currentInstallment,
      type,
      category
    });

    const structuredData = {
      description: installmentInfo.isInstallment
        ? `${description} (${installmentInfo.installmentCount}x de R$ ${installmentAmount.toFixed(2)})`
        : description,
      baseDescription: description,
      amount: installmentInfo.isInstallment ? installmentAmount : detectedAmount,
      totalAmount: detectedAmount,
      installmentAmount,
      isInstallment: installmentInfo.isInstallment,
      installmentCount: installmentInfo.installmentCount,
      installments,
      date,
      type,
      category,
      autoValidated: true
    };

    const shouldAutoSave = req.body?.autoSave === 'true' || req.body?.autoSave === true;
    const createdTransactions = [];

    if (shouldAutoSave && !transactionRoutes) {
      if (installmentInfo.isInstallment && installments.length > 1) {
        installments.forEach((inst, idx) => {
          const record = createTransactionRecord(
            {
              description: inst.description,
              amount: inst.amount,
              date: inst.date,
              type: inst.type,
              category: inst.category,
              isInstallment: true,
              installmentNumber: inst.installmentNumber,
              totalInstallments: inst.totalInstallments
            },
            idx
          );
          memoryTransactions.unshift(record);
          createdTransactions.push(record);
        });
      } else {
        const record = createTransactionRecord(structuredData, 0);
        memoryTransactions.unshift(record);
        createdTransactions.push(record);
      }
    }

    return res.status(200).json({
      ok: true,
      autoValidated: true,
      autoSaved: createdTransactions.length > 0,
      fileName: uploadedFile.originalname,
      mimeType: uploadedFile.mimetype,
      size: uploadedFile.size,
      message: rawText
        ? installmentInfo.isInstallment
          ? `Comprovante parcelado em ${installmentInfo.installmentCount}x processado com sucesso.`
          : 'Comprovante processado e validado automaticamente.'
        : 'Comprovante recebido; campos preenchidos com valores padrão.',
      data: structuredData,
      installments,
      transaction: createdTransactions[0] || null,
      transactions: createdTransactions
    });
  } catch (err) {
    console.error('Erro ao escanear comprovante:', err);
    return res.status(500).json({
      ok: false,
      error: 'Falha ao processar o comprovante.',
      details: err.message
    });
  }
}

app.post('/api/ocr', upload.any(), handleReceiptScan);
app.post('/api/scan-receipt', upload.any(), handleReceiptScan);
app.post('/api/receipts/scan', upload.any(), handleReceiptScan);

app.use('/api', (req, res) => {
  return res.status(404).json({
    ok: false,
    error: `Rota de API não encontrada: ${req.method} ${req.originalUrl}`
  });
});

app.get('*', (req, res) => {
  setNoCacheHeaders(res);
  const indexPath = path.join(frontendDir, 'index.html');
  if (fs.existsSync(indexPath)) {
    return res.sendFile(indexPath);
  }
  return res.status(404).send('Frontend não encontrado.');
});

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: `Erro no upload do arquivo: ${err.message}` });
  }
  console.error(err.stack);
  res.status(500).json({ error: 'Erro interno no servidor' });
});

const server = app.listen(PORT, () => {
  console.log(`Servidor rodando em http://localhost:${PORT}`);
  checkExpiringSubscriptions();
  setInterval(() => {
    checkExpiringSubscriptions();
  }, CHECK_INTERVAL_MS);
});

server.requestTimeout = 120000;
server.headersTimeout = 125000;