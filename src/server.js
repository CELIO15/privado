const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 10000;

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

const PLAN_PRICING = {
  monthly: 19.9,
  annual: 149.9,
  trial_7d: 0
};

app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.static(PUBLIC_DIR));

function ensureStorageFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(SUBSCRIPTIONS_FILE)) {
    fs.writeFileSync(SUBSCRIPTIONS_FILE, JSON.stringify([], null, 2), 'utf8');
  }
  if (!fs.existsSync(AUDIT_LOG_FILE)) {
    fs.writeFileSync(AUDIT_LOG_FILE, JSON.stringify([], null, 2), 'utf8');
  }
}

function readJsonArray(filePath, label) {
  ensureStorageFile();
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error(`Erro ao ler ${label}:`, err);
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
    id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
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

function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
    return digits;
  }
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
  const raw = process.env.BREVO_SENDER_EMAIL || process.env.MAIL_FROM || 'avisos@meufinanceiro.app';
  const match = String(raw).match(/^(.*)<([^>]+)>$/);
  if (match) {
    return {
      name: match[1].trim().replace(/^"|"$/g, '') || 'Meu Financeiro',
      email: match[2].trim()
    };
  }
  return {
    name: process.env.BREVO_SENDER_NAME || 'Meu Financeiro',
    email: raw.trim()
  };
}

function isAuthorizedAdmin(req) {
  const requiredKey = process.env.ADMIN_API_KEY;
  if (!requiredKey) return false;
  const provided = req.get('x-api-key') || '';
  return provided === requiredKey;
}

function inferPlanKey(record) {
  const raw = `${record?.planId || ''} ${record?.planName || ''}`.toLowerCase();
  if (record?.isTrial || raw.includes('trial') || raw.includes('7')) return 'trial_7d';
  if (raw.includes('annual') || raw.includes('anual')) return 'annual';
  return 'monthly';
}

function computeAdminSummary(records, auditLogs) {
  const nowMs = Date.now();
  let activeCount = 0;
  let trialCount = 0;
  let pendingPixCount = 0;
  let optedOutCount = 0;
  let expiredCount = 0;
  let monthlySubscribers = 0;
  let annualSubscribers = 0;
  let mrrEstimated = 0;
  let arrEstimated = 0;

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

async function sendEmailProvider({ to, subject, text }) {
  const apiKey = process.env.BREVO_API_KEY;
  const sender = parseSender();

  if (!apiKey || !to || !sender.email) {
    console.warn(`[EMAIL NÃO ENVIADO - CONFIG AUSENTE] Para: ${to || '-'} | Assunto: ${subject}`);
    return {
      ok: false,
      simulated: true,
      provider: 'brevo',
      reason: !apiKey ? 'missing_brevo_api_key' : 'missing_recipient_or_sender'
    };
  }

  try {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
        accept: 'application/json'
      },
      body: JSON.stringify({
        sender,
        to: [{ email: to }],
        subject,
        textContent: text
      })
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error('Brevo retornou erro:', response.status, JSON.stringify(data));
    } else {
      console.log('Brevo aceitou envio:', response.status, data?.messageId || '');
    }
    return { ok: response.ok, status: response.status, provider: 'brevo', data };
  } catch (err) {
    console.error('Erro ao enviar e-mail via Brevo:', err);
    return { ok: false, provider: 'brevo', error: err.message };
  }
}

async function sendWhatsAppProvider({ toDigits, bodyText, templateParams = [] }) {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const templateName = process.env.WHATSAPP_TEMPLATE_NAME;
  const templateLang = process.env.WHATSAPP_TEMPLATE_LANG || 'pt_BR';

  if (!token || !phoneNumberId || !toDigits) {
    console.warn(`[WHATSAPP NÃO ENVIADO - CONFIG AUSENTE] Para: ${toDigits || '-'}`);
    return { ok: false, simulated: true, provider: 'whatsapp_cloud', reason: 'missing_config_or_recipient' };
  }

  const payload = templateName
    ? {
        messaging_product: 'whatsapp',
        to: toDigits,
        type: 'template',
        template: {
          name: templateName,
          language: { code: templateLang },
          components: templateParams.length
            ? [
                {
                  type: 'body',
                  parameters: templateParams.map((text) => ({ type: 'text', text: String(text) }))
                }
              ]
            : undefined
        }
      }
    : {
        messaging_product: 'whatsapp',
        to: toDigits,
        type: 'text',
        text: { body: bodyText }
      };

  try {
    const response = await fetch(
      `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      }
    );
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error('WhatsApp Cloud API retornou erro:', response.status, JSON.stringify(data));
    } else {
      console.log('WhatsApp aceitou envio:', response.status, data?.messages?.[0]?.id || '');
    }
    return {
      ok: response.ok,
      status: response.status,
      provider: 'whatsapp_cloud',
      mode: templateName ? 'template' : 'text',
      data
    };
  } catch (err) {
    console.error('Erro ao enviar WhatsApp:', err);
    return { ok: false, provider: 'whatsapp_cloud', error: err.message };
  }
}

function buildMessage(record, alertType) {
  const expBR = formatDateBR(record.expiresAt);
  if (alertType === 'activation_welcome') {
    return {
      subject: `Seu ${record.planName} está ativo — Meu Financeiro`,
      body: `Olá, ${record.name}! Seu ${record.planName} foi ativado com sucesso. Vencimento: ${expBR}. Você também receberá aviso prévio antes de vencer.`,
      templateParams: [record.name, record.planName, expBR]
    };
  }
  if (alertType === 'trial_expiring') {
    return {
      subject: `Aviso: seu teste grátis vence em ${expBR}`,
      body: `Olá, ${record.name}! Seu teste gratuito do Meu Financeiro vence em ${expBR}. Acesse o app para escolher um plano.`,
      templateParams: [record.name, 'Teste Gratuito (7 dias)', expBR]
    };
  }
  return {
    subject: `Lembrete de renovação: ${record.planName} vence em ${expBR}`,
    body: `Olá, ${record.name}! Seu ${record.planName} vence em ${expBR}. Renove na aba Planos para evitar interrupção.`,
    templateParams: [record.name, record.planName, expBR]
  };
}

async function sendAlertNotification({ record, alertType }) {
  if (!record.whatsappConsent) {
    return { skipped: true, reason: 'lgpd_consent_missing', channelsSummary: 'Avisos pausados (LGPD)' };
  }

  const { subject, body, templateParams } = buildMessage(record, alertType);
  const [email, whatsapp] = await Promise.all([
    sendEmailProvider({ to: record.email, subject, text: body }),
    sendWhatsAppProvider({ toDigits: record.whatsapp, bodyText: body, templateParams })
  ]);

  const emailStatus = email.ok
    ? 'e-mail enviado (Brevo)'
    : email.simulated
      ? 'e-mail sem BREVO_API_KEY'
      : `e-mail falhou (${email.status || 'erro'})`;
  const waStatus = whatsapp.ok
    ? `WhatsApp enviado (${whatsapp.mode || 'text'})`
    : whatsapp.simulated
      ? 'WhatsApp sem WHATSAPP_TOKEN/ID'
      : `WhatsApp falhou (${whatsapp.status || 'erro'})`;

  console.log(
    `[ALERTA ${alertType.toUpperCase()}] Cliente: ${record.name} | ${waStatus} | ${emailStatus}`
  );

  return {
    alertType,
    sentAt: new Date().toISOString(),
    deliveredAny: Boolean(email.ok || whatsapp.ok),
    channelsSummary: `${waStatus} • ${emailStatus}`,
    email,
    whatsapp
  };
}

app.get('/api/health', (req, res) => {
  const indexPath = path.join(PUBLIC_DIR, 'index.html');
  res.json({
    ok: true,
    service: 'subscriptions-backend',
    port: PORT,
    cwd: PROJECT_ROOT,
    dirname: __dirname,
    publicDir: PUBLIC_DIR,
    indexExists: fs.existsSync(indexPath),
    providers: {
      emailConfigured: Boolean(process.env.BREVO_API_KEY),
      whatsappConfigured: Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID),
      whatsappMode: process.env.WHATSAPP_TEMPLATE_NAME ? 'template' : 'text',
      adminAuthEnabled: Boolean(process.env.ADMIN_API_KEY)
    }
  });
});

app.post('/api/notifications/test', async (req, res) => {
  try {
    const { email, phone, whatsapp, name } = req.body || {};
    const toEmail = String(email || '').trim().toLowerCase();
    const toPhone = normalizePhone(phone || whatsapp);

    if (!toEmail && !toPhone) {
      return res.status(400).json({ ok: false, error: 'Informe e-mail ou WhatsApp para teste.' });
    }

    const nowBR = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    const subject = 'Teste de notificações — Meu Financeiro';
    const body = `Olá, ${name || 'cliente'}! Teste de entrega do Meu Financeiro em ${nowBR}.`;

    const [emailRes, waRes] = await Promise.all([
      toEmail ? sendEmailProvider({ to: toEmail, subject, text: body }) : Promise.resolve({ skipped: true }),
      toPhone
        ? sendWhatsAppProvider({ toDigits: toPhone, bodyText: body, templateParams: [name || 'cliente', 'Teste', nowBR] })
        : Promise.resolve({ skipped: true })
    ]);

    return res.json({
      ok: Boolean(emailRes.ok || waRes.ok),
      email: emailRes,
      whatsapp: waRes
    });
  } catch (err) {
    console.error('Erro em /api/notifications/test:', err);
    return res.status(500).json({ ok: false, error: 'Falha ao testar notificações.' });
  }
});

app.post('/api/subscriptions/checkout', async (req, res) => {
  try {
    const body = req.body || {};
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const rawPhone = String(body.phone || body.whatsapp || '').replace(/\D/g, '');
    const phone = normalizePhone(body.phone || body.whatsapp);
    const whatsappConsent = Boolean(body.whatsappConsent);
    const mode = body.mode === 'upgrade' ? 'upgrade' : 'trial';
    const isTrial = body.isTrial !== undefined ? Boolean(body.isTrial) : mode === 'trial';
    const allowedStatuses = new Set(['active', 'pending_pix_confirmation', 'trial']);
    const rawStatus = String(body.status || 'active').trim();
    const paymentStatus = allowedStatuses.has(rawStatus) ? rawStatus : 'active';

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ ok: false, error: 'E-mail inválido.' });
    }

    if (rawPhone.length < 10) {
      return res.status(400).json({ ok: false, error: 'Telefone/WhatsApp inválido.' });
    }

    if (!whatsappConsent) {
      return res.status(400).json({ ok: false, error: 'Consentimento LGPD obrigatório.' });
    }

    const now = new Date();
    const defaultDays = isTrial ? 7 : 30;
    const expiresAt = parseSafeISO(body.expiresAt, now.getTime() + defaultDays * 24 * 60 * 60 * 1000);

    const records = readSubscriptions();
    const existingIndex = records.findIndex((item) => item.email === email);
    const previous = existingIndex >= 0 ? records[existingIndex] : null;

    const planName =
      String(body.planName || '').trim() || (isTrial ? 'Teste Gratuito (7 dias)' : 'Assinatura Mensal');

    const recordPayload = {
      id: previous ? previous.id : String(Date.now()),
      name: name || email.split('@')[0],
      email,
      phone,
      whatsapp: phone,
      whatsappConsent: true,
      whatsappConsentAt: now.toISOString(),
      mode,
      isTrial,
      status: paymentStatus,
      planId: body.planId || (isTrial ? 'trial_7d' : 'monthly'),
      planStatus: isTrial ? 'trial_7_days' : 'active_subscription',
      planName,
      startedAt: previous ? previous.startedAt : now.toISOString(),
      trialEndsAt: isTrial ? expiresAt : previous?.trialEndsAt || null,
      expiresAt,
      alerts: {
        welcomeSentForPlan: previous?.alerts?.welcomeSentForPlan || null,
        trialWarningSent: false,
        renewalWarningSent: false,
        trialWarningDaysBefore: 1,
        renewalWarningDaysBefore: 3
      },
      updatedAt: now.toISOString()
    };

    const planSignature = `${planName}:${expiresAt}:${paymentStatus}`;
    let dispatch = {
      skipped: true,
      deliveredAny: false,
      reason: 'pending_pix_confirmation',
      channelsSummary: 'Aguardando confirmação do PIX para disparar avisos'
    };

    if (paymentStatus !== 'pending_pix_confirmation') {
      if (recordPayload.alerts.welcomeSentForPlan !== planSignature) {
        dispatch = await sendAlertNotification({
          record: recordPayload,
          alertType: 'activation_welcome'
        });
        if (dispatch.deliveredAny) {
          recordPayload.alerts.welcomeSentForPlan = planSignature;
        }
      } else {
        dispatch = {
          skipped: true,
          deliveredAny: true,
          reason: 'already_sent_for_plan',
          channelsSummary: 'Confirmação de ativação já enviada para este plano'
        };
      }
    }

    if (existingIndex >= 0) {
      records[existingIndex] = { ...previous, ...recordPayload };
      appendAuditEvent({
        type: 'join',
        email,
        planId: recordPayload.planId,
        planName,
        status: paymentStatus,
        note: 'Atualização de plano/checkout'
      });
    } else {
      records.push(recordPayload);
      appendAuditEvent({
        type: 'join',
        email,
        planId: recordPayload.planId,
        planName,
        status: paymentStatus,
        note: 'Novo assinante registrado'
      });
    }

    writeSubscriptions(records);

    return res.status(200).json({
      ok: true,
      message: dispatch.deliveredAny
        ? 'Checkout registrado e notificações enviadas.'
        : 'Checkout registrado, mas provedores de e-mail/WhatsApp não entregaram (verifique variáveis no Render).',
      subscription: recordPayload,
      dispatch
    });
  } catch (err) {
    console.error('Erro em POST /api/subscriptions/checkout:', err);
    return res.status(500).json({ ok: false, error: 'Erro interno ao processar checkout.' });
  }
});

async function checkExpiringSubscriptions() {
  const records = readSubscriptions();
  const nowMs = Date.now();
  const oneDayMs = 24 * 60 * 60 * 1000;
  let changed = false;
  const dispatches = [];

  for (const record of records) {
    if (!record.whatsappConsent || !record.expiresAt) continue;
    if (record.status === 'pending_pix_confirmation') continue;

    const expMs = new Date(record.expiresAt).getTime();
    if (!Number.isFinite(expMs)) continue;

    const msRemaining = expMs - nowMs;

    if (
      record.isTrial &&
      !record.alerts?.trialWarningSent &&
      msRemaining > 0 &&
      msRemaining <= oneDayMs
    ) {
      const result = await sendAlertNotification({ record, alertType: 'trial_expiring' });
      if (result.deliveredAny) {
        record.alerts = { ...(record.alerts || {}), trialWarningSent: true };
        changed = true;
      }
      dispatches.push({ id: record.id, alertType: 'trial_expiring', result });
    }

    if (
      !record.isTrial &&
      !record.alerts?.renewalWarningSent &&
      msRemaining > 0 &&
      msRemaining <= 3 * oneDayMs
    ) {
      const result = await sendAlertNotification({ record, alertType: 'subscription_renewal' });
      if (result.deliveredAny) {
        record.alerts = { ...(record.alerts || {}), renewalWarningSent: true };
        changed = true;
      }
      dispatches.push({ id: record.id, alertType: 'subscription_renewal', result });
    }
  }

  if (changed) {
    writeSubscriptions(records);
  }

  return dispatches;
}

app.get('/api/subscriptions', (req, res) => {
  if (!isAuthorizedAdmin(req)) {
    return res.status(401).json({ ok: false, error: 'Não autorizado. Configure ADMIN_API_KEY e envie x-api-key.' });
  }
  const records = readSubscriptions();
  const auditLogs = readJsonArray(AUDIT_LOG_FILE, 'subscriptions_audit.json');
  const summary = computeAdminSummary(records, auditLogs);
  res.json({
    ok: true,
    count: records.length,
    summary,
    subscriptions: records,
    audit: auditLogs.slice(0, 100)
  });
});

app.post('/api/admin/subscriptions/:id/status', (req, res) => {
  if (!isAuthorizedAdmin(req)) {
    return res.status(401).json({ ok: false, error: 'Não autorizado.' });
  }
  const { id } = req.params;
  const nextStatus = String(req.body?.status || '').trim();
  const allowed = new Set(['active', 'pending_pix_confirmation', 'opted_out', 'canceled']);
  if (!allowed.has(nextStatus)) {
    return res.status(400).json({ ok: false, error: 'Status inválido.' });
  }

  const records = readSubscriptions();
  const idx = records.findIndex((r) => String(r.id) === String(id));
  if (idx < 0) {
    return res.status(404).json({ ok: false, error: 'Assinante não encontrado.' });
  }

  const target = records[idx];
  const now = new Date();
  target.status = nextStatus;
  target.whatsappConsent = nextStatus === 'active';
  if (nextStatus === 'active') {
    const isAnnual = inferPlanKey(target) === 'annual';
    const days = isAnnual ? 365 : 30;
    target.isTrial = false;
    target.expiresAt = new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
    appendAuditEvent({
      type: 'join',
      email: target.email,
      planId: target.planId,
      planName: target.planName,
      status: nextStatus,
      note: 'Ativado/confirmado pelo gestor'
    });
  } else {
    appendAuditEvent({
      type: 'opt_out',
      email: target.email,
      planId: target.planId,
      planName: target.planName,
      status: nextStatus,
      note: 'Pausado/cancelado pelo gestor'
    });
  }
  target.updatedAt = now.toISOString();
  records[idx] = target;
  writeSubscriptions(records);

  return res.json({ ok: true, subscription: target });
});

app.delete('/api/admin/subscriptions/:id', (req, res) => {
  if (!isAuthorizedAdmin(req)) {
    return res.status(401).json({ ok: false, error: 'Não autorizado.' });
  }
  const { id } = req.params;
  const records = readSubscriptions();
  const idx = records.findIndex((r) => String(r.id) === String(id));
  if (idx < 0) {
    return res.status(404).json({ ok: false, error: 'Assinante não encontrado.' });
  }
  const [removed] = records.splice(idx, 1);
  writeSubscriptions(records);
  appendAuditEvent({
    type: 'deleted',
    email: removed.email,
    planId: removed.planId,
    planName: removed.planName,
    status: 'deleted',
    note: 'Removido pelo gestor'
  });

  return res.json({ ok: true, removedId: removed.id });
});

app.post('/api/subscriptions/check-alerts', async (req, res) => {
  if (!isAuthorizedAdmin(req)) {
    return res.status(401).json({ ok: false, error: 'Não autorizado.' });
  }
  const dispatches = await checkExpiringSubscriptions();
  res.json({
    ok: true,
    message: 'Verificação de alertas executada.',
    dispatchesCount: dispatches.length,
    dispatches
  });
});

app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ ok: false, error: 'Rota de API não encontrada.' });
  }

  const indexPath = path.join(PUBLIC_DIR, 'index.html');
  if (fs.existsSync(indexPath)) {
    return res.sendFile(indexPath);
  }

  let availableFiles = [];
  let rootEntries = [];
  try {
    if (fs.existsSync(PUBLIC_DIR)) {
      availableFiles = fs.readdirSync(PUBLIC_DIR);
    }
    rootEntries = fs.readdirSync(PROJECT_ROOT);
  } catch (err) {
    availableFiles = [`Erro ao ler pasta: ${err.message}`];
  }

  return res.status(404).json({
    ok: false,
    error: 'index.html não encontrado',
    triedPath: indexPath,
    contentsOfPublicDir: availableFiles,
    contentsOfProjectRoot: rootEntries
  });
});

setInterval(() => {
  checkExpiringSubscriptions().catch((err) => {
    console.error('Erro na rotina automática de alertas:', err);
  });
}, 60 * 60 * 1000);

console.log('BUILD_MARK=ADMIN_V1');

app.listen(PORT, () => {
  ensureStorageFile();
  console.log(`Servidor rodando na porta ${PORT} | Servindo estáticos de: ${PUBLIC_DIR}`);
});