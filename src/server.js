const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT) || 10000;

const PROJECT_ROOT = process.cwd();
const CANDIDATE_PUBLIC_DIRS = [
  path.join(PROJECT_ROOT, 'frontend'),
  path.join(PROJECT_ROOT, 'src', 'frontend'),
  path.join(__dirname, 'frontend'),
  path.join(__dirname, '..', 'frontend')
];
const PUBLIC_DIR =
  CANDIDATE_PUBLIC_DIRS.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) ||
  CANDIDATE_PUBLIC_DIRS.find((dir) => fs.existsSync(dir)) ||
  CANDIDATE_PUBLIC_DIRS[0];

const DATA_DIR = path.join(PROJECT_ROOT, 'data');
const SUBSCRIPTIONS_FILE = path.join(DATA_DIR, 'subscriptions.json');
const AUDIT_LOG_FILE = path.join(DATA_DIR, 'subscriptions_audit.json');

const SESSION_COOKIE_NAME = 'mf_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const DEFAULT_ADMIN_EMAIL = 'celiorobertomorais@hotmail.com';
const WHATSAPP_VERIFY_TOKEN = String(process.env.WHATSAPP_VERIFY_TOKEN || '').trim();

const PLAN_PRICING = {
  monthly: 19.9,
  annual: 149.9,
  trial_7d: 0
};

app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  next();
});

const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors(
    allowedOrigins.length
      ? {
          origin(origin, cb) {
            if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
            return cb(new Error('Origem não permitida'));
          },
          credentials: true
        }
      : { origin: true, credentials: true }
  )
);

app.use(express.json({ limit: '512kb' }));
app.use(express.static(PUBLIC_DIR));

const fileLocks = new Map();
function withFileLock(filePath, fn) {
  const prev = fileLocks.get(filePath) || Promise.resolve();
  const next = prev.then(fn, fn);
  fileLocks.set(
    filePath,
    next.catch(() => {})
  );
  return next;
}

const rateBuckets = new Map();
function createRateLimiter({ windowMs, max, keyPrefix }) {
  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const bucketKey = `${keyPrefix}:${ip}`;
    const now = Date.now();
    const entry = rateBuckets.get(bucketKey);

    if (!entry || now > entry.resetAt) {
      rateBuckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (entry.count >= max) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        ok: false,
        error: 'Muitas requisições em sequência. Aguarde alguns instantes e tente novamente.'
      });
    }
    entry.count += 1;
    return next();
  };
}

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of rateBuckets.entries()) {
    if (now > v.resetAt) rateBuckets.delete(k);
  }
}, 5 * 60 * 1000).unref();

const authLimiter = createRateLimiter({ windowMs: 60_000, max: 15, keyPrefix: 'auth' });
const adminLimiter = createRateLimiter({ windowMs: 60_000, max: 40, keyPrefix: 'admin' });
const checkoutLimiter = createRateLimiter({ windowMs: 60_000, max: 20, keyPrefix: 'checkout' });

function ensureStorageFile() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(SUBSCRIPTIONS_FILE)) fs.writeFileSync(SUBSCRIPTIONS_FILE, JSON.stringify([], null, 2), 'utf8');
  if (!fs.existsSync(AUDIT_LOG_FILE)) fs.writeFileSync(AUDIT_LOG_FILE, JSON.stringify([], null, 2), 'utf8');
}

function readJsonArray(filePath, label) {
  ensureStorageFile();
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error(`Erro ao ler ${label}:`, err.message);
    return [];
  }
}

function writeJsonArrayAtomic(filePath, records) {
  ensureStorageFile();
  const tmpFile = `${filePath}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(records, null, 2), 'utf8');
  fs.renameSync(tmpFile, filePath);
}

function readSubscriptions() {
  return readJsonArray(SUBSCRIPTIONS_FILE, 'subscriptions.json');
}

function writeSubscriptions(records) {
  writeJsonArrayAtomic(SUBSCRIPTIONS_FILE, records);
}

function appendAuditEvent({ type, email, planId, planName, status, note }) {
  const logs = readJsonArray(AUDIT_LOG_FILE, 'subscriptions_audit.json');
  logs.unshift({
    id: `aud_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    type,
    email: email || '',
    planId: planId || null,
    planName: planName || '',
    status: status || '',
    note: note || '',
    timestamp: new Date().toISOString()
  });
  writeJsonArrayAtomic(AUDIT_LOG_FILE, logs.slice(0, 500));
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const map = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    map[key] = decodeURIComponent(val);
  }
  return map;
}

function signSessionToken(payloadObj) {
  const payload = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data || typeof data.exp !== 'number' || Date.now() > data.exp) return null;
    return data;
  } catch (_) {
    return null;
  }
}

function isHttpsRequest(req) {
  return req.secure || req.get('x-forwarded-proto') === 'https';
}

function setSessionCookie(res, req, payloadObj) {
  const token = signSessionToken(payloadObj);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
  ];
  if (isHttpsRequest(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res, req) {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0'
  ];
  if (isHttpsRequest(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function getSessionFromRequest(req) {
  const cookies = parseCookies(req);
  return verifySessionToken(cookies[SESSION_COOKIE_NAME]);
}

function safeEqual(aRaw, bRaw) {
  const a = Buffer.from(String(aRaw || ''), 'utf8');
  const b = Buffer.from(String(bRaw || ''), 'utf8');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isAuthorizedAdmin(req) {
  const session = getSessionFromRequest(req);
  if (session && session.role === 'admin') return true;

  const requiredKey = String(process.env.ADMIN_API_KEY || '').trim();
  if (!requiredKey) return false;
  const provided = String(req.get('x-api-key') || '').trim();
  return safeEqual(provided, requiredKey);
}

function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) return digits;
  return `55${digits}`;
}

function formatDateBR(isoDate) {
  const d = new Date(isoDate);
  if (!Number.isFinite(d.getTime())) return String(isoDate || '');
  return d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

function parseSafeISO(rawDate, fallbackMs) {
  if (rawDate) {
    const parsed = Date.parse(String(rawDate));
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  return new Date(fallbackMs).toISOString();
}

function parseSender() {
  const raw = String(process.env.BREVO_SENDER_EMAIL || process.env.MAIL_FROM || 'avisos@meufinanceiro.app').trim();
  const match = raw.match(/^(.*)<([^>]+)>$/);
  if (match) {
    return {
      name: match[1].trim().replace(/^"|"$/g, '') || 'Meu Financeiro',
      email: match[2].trim()
    };
  }
  return {
    name: String(process.env.BREVO_SENDER_NAME || 'Meu Financeiro').trim(),
    email: raw
  };
}

function inferPlanKey(record) {
  const raw = `${record?.planId || ''} ${record?.planName || ''}`.toLowerCase();
  if (record?.isTrial || raw.includes('trial') || raw.includes('7')) return 'trial_7d';
  if (raw.includes('annual') || raw.includes('anual')) return 'annual';
  return 'monthly';
}

function computeAdminSummary(records, auditLogs) {
  const nowMs = Date.now();
  let activeCount = 0, trialCount = 0, pendingPixCount = 0, optedOutCount = 0, expiredCount = 0;
  let monthlySubscribers = 0, annualSubscribers = 0, mrrEstimated = 0, arrEstimated = 0;

  for (const r of records) {
    const planKey = inferPlanKey(r);
    const optedOut = r.whatsappConsent === false || r.status === 'opted_out' || r.status === 'canceled';
    const isPendingPix = r.status === 'pending_pix_confirmation';
    const expMs = r.expiresAt ? new Date(r.expiresAt).getTime() : NaN;
    const isExpired = Number.isFinite(expMs) && expMs < nowMs && !r.isTrial;

    if (optedOut) optedOutCount += 1;
    else if (isPendingPix) pendingPixCount += 1;
    else if (isExpired) expiredCount += 1;
    else if (planKey === 'trial_7d') trialCount += 1;
    else {
      activeCount += 1;
      if (planKey === 'annual') {
        annualSubscribers += 1;
        arrEstimated += PLAN_PRICING.annual;
        mrrEstimated += PLAN_PRICING.annual / 12;
      } else {
        monthlySubscribers += 1;
        mrrEstimated += PLAN_PRICING.monthly;
        arrEstimated += PLAN_PRICING.monthly * 12;
      }
    }
  }

  const joinsCount = auditLogs.filter((e) => e.type === 'join' || e.type === 'activation').length;
  const exitsCount = auditLogs.filter((e) => e.type === 'exit' || e.type === 'opt_out' || e.type === 'deleted').length;

  return {
    pricing: PLAN_PRICING,
    totalRecords: records.length,
    activeCount,
    trialCount,
    pendingPixCount,
    optedOutCount,
    expiredCount,
    monthlySubscribers,
    annualSubscribers,
    mrrEstimated: Number(mrrEstimated.toFixed(2)),
    arrEstimated: Number(arrEstimated.toFixed(2)),
    joinsCount,
    exitsCount
  };
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function sendEmailProvider({ to, subject, text }) {
  const apiKey = String(process.env.BREVO_API_KEY || '').trim();
  const sender = parseSender();

  if (!apiKey || !to || !sender.email) {
    console.warn('[E-mail/Brevo] Variáveis ausentes ou destinatário vazio:', {
      hasApiKey: Boolean(apiKey),
      hasSender: Boolean(sender.email),
      to: Boolean(to)
    });
    return { ok: false, simulated: true, provider: 'brevo', error: 'missing_brevo_env_or_recipient' };
  }

  try {
    const response = await fetchWithTimeout('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': apiKey, 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender, to: [{ email: to }], subject, textContent: text })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error('[E-mail/Brevo] Erro:', response.status, JSON.stringify(data));
    } else {
      console.log('[E-mail/Brevo] Enviado com sucesso:', data?.messageId || 'sem id');
    }
    return {
      ok: response.ok,
      status: response.status,
      provider: 'brevo',
      messageId: data?.messageId || null,
      error: response.ok ? null : data?.message || `HTTP ${response.status}`
    };
  } catch (err) {
    console.error('[E-mail/Brevo] Falha na requisição:', err.message);
    return { ok: false, provider: 'brevo', error: err.message };
  }
}

async function sendWhatsAppProvider({ toDigits, bodyText, templateParams = [] }) {
  const token = String(process.env.WHATSAPP_TOKEN || '').trim();
  const phoneNumberId = String(process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const templateName = String(process.env.WHATSAPP_TEMPLATE_NAME || '').trim();
  const templateLang = String(process.env.WHATSAPP_TEMPLATE_LANG || 'pt_BR').trim();
  const cleanDigits = normalizePhone(toDigits);

  if (!token || !phoneNumberId || !cleanDigits) {
    console.warn('[WhatsApp] Variáveis ausentes ou telefone vazio:', {
      hasToken: Boolean(token),
      hasPhoneNumberId: Boolean(phoneNumberId),
      toDigits: cleanDigits || '(vazio)'
    });
    return { ok: false, simulated: true, provider: 'whatsapp_cloud', error: 'missing_whatsapp_env_or_phone' };
  }

  let payload;
  if (templateName) {
    const templateObj = {
      name: templateName,
      language: { code: templateLang }
    };
    if (Array.isArray(templateParams) && templateParams.length > 0) {
      templateObj.components = [
        {
          type: 'body',
          parameters: templateParams.map((text) => ({ type: 'text', text: String(text) }))
        }
      ];
    }
    payload = {
      messaging_product: 'whatsapp',
      to: cleanDigits,
      type: 'template',
      template: templateObj
    };
  } else {
    payload = {
      messaging_product: 'whatsapp',
      to: cleanDigits,
      type: 'text',
      text: { body: bodyText }
    };
  }

  try {
    const response = await fetchWithTimeout(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      console.error('[WhatsApp] Erro da Meta:', response.status, JSON.stringify(data));
    } else {
      console.log('[WhatsApp] Enviado com sucesso:', data?.messages?.[0]?.id || 'sem id');
    }

    return {
      ok: response.ok,
      status: response.status,
      provider: 'whatsapp_cloud',
      messageId: data?.messages?.[0]?.id || null,
      error: response.ok ? null : data?.error?.message || `HTTP ${response.status}`
    };
  } catch (err) {
    console.error('[WhatsApp] Falha na requisição:', err.message);
    return { ok: false, provider: 'whatsapp_cloud', error: err.message };
  }
}

function buildMessage(record, alertType) {
  const expBR = formatDateBR(record.expiresAt);
  if (alertType === 'activation_welcome') {
    return {
      subject: `Seu ${record.planName} está ativo — Meu Financeiro`,
      body: `Olá, ${record.name}! Seu ${record.planName} foi ativado com sucesso. Vencimento: ${expBR}.`,
      templateParams: [record.name, record.planName, expBR]
    };
  }
  if (alertType === 'trial_expiring') {
    return {
      subject: `Aviso: seu teste grátis vence em ${expBR}`,
      body: `Olá, ${record.name}! Seu teste gratuito do Meu Financeiro vence em ${expBR}.`,
      templateParams: [record.name, 'Teste Gratuito (7 dias)', expBR]
    };
  }
  return {
    subject: `Lembrete de renovação: ${record.planName} vence em ${expBR}`,
    body: `Olá, ${record.name}! Seu ${record.planName} vence em ${expBR}.`,
    templateParams: [record.name, record.planName, expBR]
  };
}

async function sendAlertNotification({ record, alertType, channels = { email: true, whatsapp: true } }) {
  if (!record.whatsappConsent) return { skipped: true, reason: 'lgpd_consent_missing', channelsSummary: 'Avisos pausados' };
  const { subject, body, templateParams } = buildMessage(record, alertType);

  const [email, whatsapp] = await Promise.all([
    channels.email
      ? sendEmailProvider({ to: record.email, subject, text: body })
      : Promise.resolve({ ok: true, skipped: true, error: null }),
    channels.whatsapp
      ? sendWhatsAppProvider({ toDigits: record.whatsapp, bodyText: body, templateParams })
      : Promise.resolve({ ok: true, skipped: true, error: null })
  ]);

  return {
    alertType,
    sentAt: new Date().toISOString(),
    deliveredAny: Boolean(email.ok || whatsapp.ok),
    channelsSummary: [
      whatsapp.ok ? 'WhatsApp enviado' : 'WhatsApp indisponível',
      email.ok ? 'E-mail enviado' : 'E-mail indisponível'
    ].join(' • '),
    email: { ok: Boolean(email.ok), skipped: Boolean(email.skipped), simulated: Boolean(email.simulated), error: email.error || null },
    whatsapp: { ok: Boolean(whatsapp.ok), skipped: Boolean(whatsapp.skipped), simulated: Boolean(whatsapp.simulated), error: whatsapp.error || null }
  };
}

// ======================================================
// WEBHOOK DO WHATSAPP CLOUD API (META)
// ======================================================

// 1) Verificação do webhook pela Meta (GET /webhook)
app.get('/webhook', (req, res) => {
  const mode = String(req.query['hub.mode'] || '').trim();
  const token = String(req.query['hub.verify_token'] || '').trim();
  const challenge = String(req.query['hub.challenge'] || '');

  if (!WHATSAPP_VERIFY_TOKEN) {
    console.error('[Webhook WhatsApp] WHATSAPP_VERIFY_TOKEN não está definido no ambiente do Render.');
    return res.sendStatus(500);
  }

  if (mode === 'subscribe' && safeEqual(token, WHATSAPP_VERIFY_TOKEN)) {
    console.log('[Webhook WhatsApp] Verificação concluída com sucesso.');
    return res.status(200).type('text/plain').send(challenge);
  }

  console.warn('[Webhook WhatsApp] Falha na verificação:', {
    mode,
    tokenRecebido: token ? `${token.slice(0, 3)}***` : '(vazio)',
    tokenConfigurado: `${WHATSAPP_VERIFY_TOKEN.slice(0, 3)}***`,
    tamanhoRecebido: token.length,
    tamanhoConfigurado: WHATSAPP_VERIFY_TOKEN.length
  });
  return res.sendStatus(403);
});

// 2) Recebimento de mensagens e eventos da Meta (POST /webhook)
app.post('/webhook', (req, res) => {
  const body = req.body;

  if (body?.object === 'whatsapp_business_account') {
    const entries = Array.isArray(body.entry) ? body.entry : [];
    for (const entry of entries) {
      const changes = Array.isArray(entry.changes) ? entry.changes : [];
      for (const change of changes) {
        const value = change.value || {};

        const messages = Array.isArray(value.messages) ? value.messages : [];
        for (const msg of messages) {
          console.log('[Webhook WhatsApp] Mensagem recebida:', {
            from: msg.from,
            type: msg.type,
            text: msg.text?.body || null
          });
        }

        const statuses = Array.isArray(value.statuses) ? value.statuses : [];
        for (const st of statuses) {
          const payload = {
            id: st.id,
            recipient_id: st.recipient_id,
            status: st.status,
            timestamp: st.timestamp,
            errors: st.errors || null
          };

          if (st.status === 'failed' || (Array.isArray(st.errors) && st.errors.length > 0)) {
            console.error('[Webhook WhatsApp] Falha na entrega:', JSON.stringify(payload));
          } else {
            console.log('[Webhook WhatsApp] Status de entrega:', JSON.stringify(payload));
          }
        }
      }
    }
    return res.sendStatus(200);
  }

  return res.sendStatus(404);
});

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'meu-financeiro-api',
    indexExists: fs.existsSync(path.join(PUBLIC_DIR, 'index.html')),
    webhookConfigured: Boolean(WHATSAPP_VERIFY_TOKEN),
    whatsappSendConfigured: Boolean(
      String(process.env.WHATSAPP_TOKEN || '').trim() &&
      String(process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim()
    ),
    emailConfigured: Boolean(String(process.env.BREVO_API_KEY || '').trim())
  });
});

app.get('/api/auth/session', (req, res) => {
  const session = getSessionFromRequest(req);
  if (!session) return res.json({ ok: true, authenticated: false, user: null });
  return res.json({
    ok: true,
    authenticated: true,
    user: { email: session.email, role: session.role || 'subscriber' }
  });
});

app.post('/api/auth/login', authLimiter, (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  const adminEmail = String(process.env.ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL).trim().toLowerCase();
  const adminPassword = String(process.env.ADMIN_PASSWORD || '');

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return res.status(401).json({ ok: false, error: 'Credenciais inválidas.' });
  }

  if (adminEmail && safeEqual(email, adminEmail)) {
    if (!adminPassword) {
      return res.status(401).json({ ok: false, error: 'Configure ADMIN_PASSWORD no Render para acessar como gestor.' });
    }
    if (!safeEqual(password, adminPassword)) {
      return res.status(401).json({ ok: false, error: 'E-mail ou senha de administrador inválidos.' });
    }
    const payload = { email, role: 'admin', exp: Date.now() + SESSION_TTL_MS };
    setSessionCookie(res, req, payload);
    return res.json({ ok: true, user: { email, role: 'admin' } });
  }

  const records = readSubscriptions();
  const knownSubscriber = records.find((r) => String(r.email || '').toLowerCase() === email);
  if (!knownSubscriber && !password) {
    return res.status(401).json({ ok: false, error: 'E-mail ou senha inválidos.' });
  }

  const payload = { email, role: 'subscriber', exp: Date.now() + SESSION_TTL_MS };
  setSessionCookie(res, req, payload);
  return res.json({ ok: true, user: { email, role: 'subscriber' } });
});

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(res, req);
  return res.json({ ok: true });
});

app.post('/api/notifications/test', adminLimiter, async (req, res) => {
  if (!isAuthorizedAdmin(req)) return res.status(401).json({ ok: false, error: 'Acesso restrito ao administrador.' });
  const { email, phone, whatsapp } = req.body || {};
  const toEmail = String(email || '').trim().toLowerCase();
  const toPhone = normalizePhone(phone || whatsapp);
  if (!toEmail && !toPhone) return res.status(400).json({ ok: false, error: 'Informe e-mail ou WhatsApp para teste.' });
  const nowBR = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const [emailRes, waRes] = await Promise.all([
    toEmail ? sendEmailProvider({ to: toEmail, subject: 'Teste — Meu Financeiro', text: `Teste em ${nowBR}` }) : Promise.resolve({ skipped: true }),
    toPhone ? sendWhatsAppProvider({ toDigits: toPhone, bodyText: `Teste em ${nowBR}` }) : Promise.resolve({ skipped: true })
  ]);
  return res.json({
    ok: Boolean(emailRes.ok || waRes.ok),
    email: { ok: Boolean(emailRes.ok), error: emailRes.error || null },
    whatsapp: { ok: Boolean(waRes.ok), error: waRes.error || null }
  });
});

app.post('/api/subscriptions/checkout', checkoutLimiter, async (req, res) => {
  try {
    const body = req.body || {};
    const name = String(body.name || '').trim().slice(0, 80);
    const email = String(body.email || '').trim().toLowerCase().slice(0, 120);
    const rawPhone = String(body.phone || body.whatsapp || '').replace(/\D/g, '');
    const phone = normalizePhone(body.phone || body.whatsapp);
    const whatsappConsent = Boolean(body.whatsappConsent);
    const mode = body.mode === 'upgrade' ? 'upgrade' : 'trial';
    const isTrial = body.isTrial !== undefined ? Boolean(body.isTrial) : mode === 'trial';
    const allowedStatuses = new Set(['active', 'pending_pix_confirmation', 'trial']);
    const rawStatus = String(body.status || 'active').trim();
    const paymentStatus = allowedStatuses.has(rawStatus) ? rawStatus : 'active';

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return res.status(400).json({ ok: false, error: 'E-mail inválido.' });
    if (rawPhone.length < 10 || rawPhone.length > 13) return res.status(400).json({ ok: false, error: 'Telefone/WhatsApp inválido.' });
    if (!whatsappConsent) return res.status(400).json({ ok: false, error: 'Consentimento LGPD obrigatório.' });

    const now = new Date();
    const defaultDays = isTrial ? 7 : 30;
    const expiresAt = parseSafeISO(body.expiresAt, now.getTime() + defaultDays * 24 * 60 * 60 * 1000);
    const planName = String(body.planName || '').trim().slice(0, 60) || (isTrial ? 'Teste Gratuito (7 dias)' : 'Assinatura Mensal');
    const planId = ['trial_7d', 'monthly', 'annual'].includes(body.planId) ? body.planId : isTrial ? 'trial_7d' : 'monthly';

    const result = await withFileLock(SUBSCRIPTIONS_FILE, async () => {
      const records = readSubscriptions();
      const existingIndex = records.findIndex((item) => item.email === email);
      const previous = existingIndex >= 0 ? records[existingIndex] : null;
      const prevAlerts = previous?.alerts || {};

      const recordPayload = {
        id: previous ? previous.id : `${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        name: name || email.split('@')[0],
        email,
        phone,
        whatsapp: phone,
        whatsappConsent: true,
        whatsappConsentAt: now.toISOString(),
        mode,
        isTrial,
        status: paymentStatus,
        planId,
        planStatus: isTrial ? 'trial_7_days' : 'active_subscription',
        planName,
        startedAt: previous ? previous.startedAt : now.toISOString(),
        trialEndsAt: isTrial ? expiresAt : previous?.trialEndsAt || null,
        expiresAt,
        alerts: {
          welcomeSentForPlan: prevAlerts.welcomeSentForPlan || null,
          emailWelcomeSentForPlan: prevAlerts.emailWelcomeSentForPlan || null,
          whatsappWelcomeSentForPlan: prevAlerts.whatsappWelcomeSentForPlan || null,
          trialWarningSent: Boolean(prevAlerts.trialWarningSent),
          renewalWarningSent: Boolean(prevAlerts.renewalWarningSent)
        },
        updatedAt: now.toISOString()
      };

      const planSignature = `${planName}:${expiresAt}:${paymentStatus}`;
      let dispatch = { skipped: true, deliveredAny: false, channelsSummary: 'Aguardando confirmação do PIX' };

      if (paymentStatus !== 'pending_pix_confirmation') {
        const needsEmail = recordPayload.alerts.emailWelcomeSentForPlan !== planSignature;
        const needsWhatsApp = recordPayload.alerts.whatsappWelcomeSentForPlan !== planSignature;

        if (needsEmail || needsWhatsApp) {
          dispatch = await sendAlertNotification({
            record: recordPayload,
            alertType: 'activation_welcome',
            channels: { email: needsEmail, whatsapp: needsWhatsApp }
          });

          if (dispatch.email?.ok) {
            recordPayload.alerts.emailWelcomeSentForPlan = planSignature;
          }
          if (dispatch.whatsapp?.ok) {
            recordPayload.alerts.whatsappWelcomeSentForPlan = planSignature;
          }
          if (dispatch.email?.ok && dispatch.whatsapp?.ok) {
            recordPayload.alerts.welcomeSentForPlan = planSignature;
          }
        } else {
          dispatch = { skipped: true, deliveredAny: true, channelsSummary: 'Confirmação de ativação já enviada' };
        }
      }

      if (existingIndex >= 0) records[existingIndex] = { ...previous, ...recordPayload };
      else records.push(recordPayload);
      writeSubscriptions(records);

      await withFileLock(AUDIT_LOG_FILE, async () => {
        appendAuditEvent({
          type: 'join',
          email,
          planId: recordPayload.planId,
          planName,
          status: paymentStatus,
          note: existingIndex >= 0 ? 'Atualização de plano/checkout' : 'Novo assinante registrado'
        });
      });

      return { recordPayload, dispatch };
    });

    return res.status(200).json({ ok: true, message: 'Assinatura registrada.', dispatch: result.dispatch });
  } catch (err) {
    console.error('Erro em POST /api/subscriptions/checkout:', err.message);
    return res.status(500).json({ ok: false, error: 'Erro interno ao processar checkout.' });
  }
});

async function checkExpiringSubscriptions() {
  return withFileLock(SUBSCRIPTIONS_FILE, async () => {
    const records = readSubscriptions();
    const nowMs = Date.now();
    const oneDayMs = 24 * 60 * 60 * 1000;
    let changed = false;
    const dispatches = [];

    for (const record of records) {
      if (!record.whatsappConsent || !record.expiresAt || record.status === 'pending_pix_confirmation') continue;
      const expMs = new Date(record.expiresAt).getTime();
      if (!Number.isFinite(expMs)) continue;
      const msRemaining = expMs - nowMs;

      if (record.isTrial && !record.alerts?.trialWarningSent && msRemaining > 0 && msRemaining <= oneDayMs) {
        const result = await sendAlertNotification({ record, alertType: 'trial_expiring' });
        if (result.whatsapp?.ok) {
          record.alerts = { ...(record.alerts || {}), trialWarningSent: true };
          changed = true;
        }
        dispatches.push({ id: record.id, alertType: 'trial_expiring', ok: result.whatsapp?.ok || result.deliveredAny });
      }
      if (!record.isTrial && !record.alerts?.renewalWarningSent && msRemaining > 0 && msRemaining <= 3 * oneDayMs) {
        const result = await sendAlertNotification({ record, alertType: 'subscription_renewal' });
        if (result.whatsapp?.ok) {
          record.alerts = { ...(record.alerts || {}), renewalWarningSent: true };
          changed = true;
        }
        dispatches.push({ id: record.id, alertType: 'subscription_renewal', ok: result.whatsapp?.ok || result.deliveredAny });
      }
    }
    if (changed) writeSubscriptions(records);
    return dispatches;
  });
}

app.get('/api/subscriptions', adminLimiter, (req, res) => {
  if (!isAuthorizedAdmin(req)) return res.status(401).json({ ok: false, error: 'Não autorizado. Faça login como administrador.' });
  const records = readSubscriptions();
  const auditLogs = readJsonArray(AUDIT_LOG_FILE, 'subscriptions_audit.json');
  const summary = computeAdminSummary(records, auditLogs);
  res.json({ ok: true, count: records.length, summary, subscriptions: records, audit: auditLogs.slice(0, 100) });
});

app.get('/api/admin/subscriptions/export.csv', adminLimiter, (req, res) => {
  if (!isAuthorizedAdmin(req)) return res.status(401).json({ ok: false, error: 'Não autorizado.' });
  const records = readSubscriptions();
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const headers = ['ID', 'Nome', 'Email', 'Telefone', 'Plano', 'Status', 'Inicio', 'Vencimento'];
  const rows = records.map((r) => [r.id, r.name, r.email, r.phone, r.planName, r.status, r.startedAt, r.expiresAt].map(esc).join(';'));
  const csv = '\uFEFF' + [headers.map(esc).join(';'), ...rows].join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="assinantes-meu-financeiro.csv"');
  return res.send(csv);
});

app.post('/api/admin/subscriptions/:id/status', adminLimiter, async (req, res) => {
  if (!isAuthorizedAdmin(req)) return res.status(401).json({ ok: false, error: 'Não autorizado.' });
  const { id } = req.params;
  const nextStatus = String(req.body?.status || '').trim();
  if (!new Set(['active', 'pending_pix_confirmation', 'opted_out', 'canceled']).has(nextStatus)) {
    return res.status(400).json({ ok: false, error: 'Status inválido.' });
  }
  const out = await withFileLock(SUBSCRIPTIONS_FILE, async () => {
    const records = readSubscriptions();
    const idx = records.findIndex((r) => String(r.id) === String(id));
    if (idx < 0) return { notFound: true };
    const target = records[idx];
    const now = new Date();
    target.status = nextStatus;
    target.whatsappConsent = nextStatus === 'active';
    if (nextStatus === 'active') {
      const days = inferPlanKey(target) === 'annual' ? 365 : 30;
      target.isTrial = false;
      target.expiresAt = new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
    }
    target.updatedAt = now.toISOString();
    records[idx] = target;
    writeSubscriptions(records);
    await withFileLock(AUDIT_LOG_FILE, async () => {
      appendAuditEvent({ type: nextStatus === 'active' ? 'join' : 'opt_out', email: target.email, planId: target.planId, planName: target.planName, status: nextStatus, note: 'Atualizado pelo gestor' });
    });
    return { target };
  });
  if (out.notFound) return res.status(404).json({ ok: false, error: 'Assinante não encontrado.' });
  return res.json({ ok: true, subscription: out.target });
});

app.delete('/api/admin/subscriptions/:id', adminLimiter, async (req, res) => {
  if (!isAuthorizedAdmin(req)) return res.status(401).json({ ok: false, error: 'Não autorizado.' });
  const { id } = req.params;
  const out = await withFileLock(SUBSCRIPTIONS_FILE, async () => {
    const records = readSubscriptions();
    const idx = records.findIndex((r) => String(r.id) === String(id));
    if (idx < 0) return { notFound: true };
    const [removed] = records.splice(idx, 1);
    writeSubscriptions(records);
    await withFileLock(AUDIT_LOG_FILE, async () => {
      appendAuditEvent({ type: 'deleted', email: removed.email, planId: removed.planId, planName: removed.planName, status: 'deleted', note: 'Removido pelo gestor' });
    });
    return { removed };
  });
  if (out.notFound) return res.status(404).json({ ok: false, error: 'Assinante não encontrado.' });
  return res.json({ ok: true, removedId: out.removed.id });
});

app.post('/api/subscriptions/check-alerts', adminLimiter, async (req, res) => {
  if (!isAuthorizedAdmin(req)) return res.status(401).json({ ok: false, error: 'Não autorizado.' });
  const dispatches = await checkExpiringSubscriptions();
  res.json({ ok: true, message: 'Verificação de alertas executada.', dispatchesCount: dispatches.length, dispatches });
});

app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ ok: false, error: 'Rota de API não encontrada.' });
  const indexPath = path.join(PUBLIC_DIR, 'index.html');
  if (fs.existsSync(indexPath)) return res.sendFile(indexPath);
  return res.status(404).json({ ok: false, error: 'Interface não encontrada.' });
});

setInterval(() => {
  checkExpiringSubscriptions().catch((err) => console.error('Erro na rotina de alertas:', err.message));
}, 60 * 60 * 1000).unref();

process.on('unhandledRejection', (err) => console.error('Unhandled rejection:', err?.message || err));

app.listen(PORT, () => {
  ensureStorageFile();
  console.log(`Servidor rodando na porta ${PORT}`);
});