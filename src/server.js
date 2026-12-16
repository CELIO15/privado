const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

const CANDIDATE_DIRS = [
  path.join(__dirname, 'frontend'),
  path.join(__dirname, 'public'),
  __dirname
];

const PUBLIC_DIR =
  CANDIDATE_DIRS.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) ||
  path.join(__dirname, 'frontend');

const DATA_DIR = path.join(__dirname, 'data');
const SUBSCRIPTIONS_FILE = path.join(DATA_DIR, 'subscriptions.json');

app.use(cors());
app.use(express.json());
app.use(express.static(PUBLIC_DIR));

function ensureStorageFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(SUBSCRIPTIONS_FILE)) {
    fs.writeFileSync(SUBSCRIPTIONS_FILE, JSON.stringify([], null, 2), 'utf8');
  }
}

function readSubscriptions() {
  ensureStorageFile();
  try {
    const raw = fs.readFileSync(SUBSCRIPTIONS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error('Erro ao ler subscriptions.json:', err);
    return [];
  }
}

function writeSubscriptions(records) {
  ensureStorageFile();
  fs.writeFileSync(SUBSCRIPTIONS_FILE, JSON.stringify(records, null, 2), 'utf8');
}

function normalizePhone(phone) {
  return String(phone || '').replace(/\D/g, '');
}

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'subscriptions-backend',
    publicDir: PUBLIC_DIR
  });
});

app.post('/api/subscriptions/checkout', async (req, res) => {
  try {
    const body = req.body || {};
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const phone = normalizePhone(body.phone || body.whatsapp);
    const whatsappConsent = Boolean(body.whatsappConsent);
    const mode = body.mode === 'upgrade' ? 'upgrade' : 'trial';
    const isTrial = body.isTrial !== undefined ? Boolean(body.isTrial) : mode === 'trial';

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ ok: false, error: 'E-mail inválido.' });
    }

    if (phone.length < 10) {
      return res.status(400).json({ ok: false, error: 'Telefone/WhatsApp inválido.' });
    }

    if (!whatsappConsent) {
      return res.status(400).json({ ok: false, error: 'Consentimento LGPD obrigatório.' });
    }

    const now = new Date();
    const defaultDays = isTrial ? 7 : 30;
    const calculatedEnd = new Date(now.getTime() + defaultDays * 24 * 60 * 60 * 1000);
    const expiresAt = body.expiresAt
      ? new Date(body.expiresAt).toISOString()
      : calculatedEnd.toISOString();

    const records = readSubscriptions();
    const existingIndex = records.findIndex(
      (item) => item.email === email || item.phone === phone
    );

    const recordPayload = {
      id: existingIndex >= 0 ? records[existingIndex].id : String(Date.now()),
      name: name || email.split('@')[0],
      email,
      phone,
      whatsapp: phone,
      whatsappConsent: true,
      whatsappConsentAt: now.toISOString(),
      mode,
      isTrial,
      planStatus: isTrial ? 'trial_7_days' : 'active_subscription',
      planName:
        body.planName || (isTrial ? 'Teste Gratuito (7 dias)' : 'Assinatura Mensal'),
      startedAt: existingIndex >= 0 ? records[existingIndex].startedAt : now.toISOString(),
      trialEndsAt: isTrial
        ? expiresAt
        : records[existingIndex]?.trialEndsAt || null,
      expiresAt,
      alerts: {
        trialWarningSent: false,
        renewalWarningSent: false,
        trialWarningDaysBefore: 1,
        renewalWarningDaysBefore: 3
      },
      updatedAt: now.toISOString()
    };

    if (existingIndex >= 0) {
      records[existingIndex] = { ...records[existingIndex], ...recordPayload };
    } else {
      records.push(recordPayload);
    }

    writeSubscriptions(records);

    return res.status(200).json({
      ok: true,
      message: 'Checkout registrado e alertas agendados com sucesso.',
      subscription: recordPayload
    });
  } catch (err) {
    console.error('Erro em POST /api/subscriptions/checkout:', err);
    return res.status(500).json({ ok: false, error: 'Erro interno ao processar checkout.' });
  }
});

async function sendAlertNotification({ channel, record, alertType }) {
  // Integre aqui o seu provedor de WhatsApp (ex.: Evolution API / Twilio / Meta Cloud API)
  // e seu provedor de e-mail (ex.: Resend / Nodemailer / SendGrid).
  console.log(
    `[ALERTA ${alertType.toUpperCase()}] Canal: ${channel} | Cliente: ${record.name} | WhatsApp: ${record.phone} | E-mail: ${record.email} | Vence em: ${record.expiresAt}`
  );
}

async function checkExpiringSubscriptions() {
  const records = readSubscriptions();
  const nowMs = Date.now();
  const oneDayMs = 24 * 60 * 60 * 1000;
  let changed = false;

  for (const record of records) {
    if (!record.whatsappConsent || !record.expiresAt) continue;

    const expMs = new Date(record.expiresAt).getTime();
    if (!Number.isFinite(expMs)) continue;

    const msRemaining = expMs - nowMs;

    // Aviso de fim do teste de 7 dias (faltando até 24h para encerrar)
    if (
      record.isTrial &&
      !record.alerts?.trialWarningSent &&
      msRemaining > 0 &&
      msRemaining <= oneDayMs
    ) {
      await sendAlertNotification({
        channel: 'whatsapp+email',
        record,
        alertType: 'trial_expiring'
      });
      record.alerts = { ...(record.alerts || {}), trialWarningSent: true };
      changed = true;
    }

    // Aviso de renovação da assinatura (faltando até 3 dias para vencer)
    if (
      !record.isTrial &&
      !record.alerts?.renewalWarningSent &&
      msRemaining > 0 &&
      msRemaining <= 3 * oneDayMs
    ) {
      await sendAlertNotification({
        channel: 'whatsapp+email',
        record,
        alertType: 'subscription_renewal'
      });
      record.alerts = { ...(record.alerts || {}), renewalWarningSent: true };
      changed = true;
    }
  }

  if (changed) {
    writeSubscriptions(records);
  }
}

app.get('/api/subscriptions', (req, res) => {
  const records = readSubscriptions();
  res.json({ ok: true, count: records.length, subscriptions: records });
});

app.post('/api/subscriptions/check-alerts', async (req, res) => {
  await checkExpiringSubscriptions();
  res.json({ ok: true, message: 'Verificação de alertas executada.' });
});

// Fallback para servir o index.html em rotas que não são da API
app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) {
    return next();
  }
  const indexPath = path.join(PUBLIC_DIR, 'index.html');
  if (fs.existsSync(indexPath)) {
    return res.sendFile(indexPath);
  }
  return res
    .status(404)
    .send('Arquivo index.html não encontrado nas pastas frontend, public ou raiz.');
});

// Verifica vencimentos a cada 1 hora enquanto o servidor estiver ativo
setInterval(() => {
  checkExpiringSubscriptions().catch((err) => {
    console.error('Erro na rotina automática de alertas:', err);
  });
}, 60 * 60 * 1000);

app.listen(PORT, () => {
  ensureStorageFile();
  console.log(`Servidor rodando na porta ${PORT} | Servindo estáticos de: ${PUBLIC_DIR}`);
});