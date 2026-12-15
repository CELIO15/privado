const express = require('express');
const router = express.Router();

// Armazenamento temporário em memória para usuários
const usersDb = new Map();

// Middleware para proteger rotas administrativas via header x-admin-key
function requireAdmin(req, res, next) {
  const adminHeader = String(req.headers['x-admin-key'] || '').trim();
  const expectedKey = String(process.env.ADMIN_KEY || '').trim();

  if (!expectedKey || adminHeader !== expectedKey) {
    return res.status(403).json({
      status: 'error',
      message: 'Acesso negado.',
    });
  }

  return next();
}

// Rotas públicas de usuário / autenticação
router.post('/api/auth/register', (req, res) => {
  const {
    name,
    email,
    phone,
    whatsappConsent,
    whatsappConsentAt,
    trialEndsAt,
  } = req.body || {};

  if (!name || !email) {
    return res.status(400).json({
      status: 'error',
      message: 'Nome e e-mail são obrigatórios.',
    });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const nowIso = new Date().toISOString();
  const defaultTrialEndsAt = new Date(
    Date.now() + 7 * 24 * 60 * 60 * 1000
  ).toISOString();

  const userRecord = {
    name: String(name).trim(),
    email: normalizedEmail,
    phone: phone ? String(phone).replace(/\D/g, '') : '',
    whatsappConsent: Boolean(whatsappConsent),
    whatsappConsentAt: whatsappConsent ? whatsappConsentAt || nowIso : null,
    trialEndsAt: trialEndsAt || defaultTrialEndsAt,
    updatedAt: nowIso,
  };

  usersDb.set(normalizedEmail, userRecord);

  return res.status(201).json({
    status: 'success',
    message: 'Usuário registrado com sucesso.',
    user: {
      name: userRecord.name,
      email: userRecord.email,
      phone: userRecord.phone,
      whatsappConsent: userRecord.whatsappConsent,
      whatsappConsentAt: userRecord.whatsappConsentAt,
      trialEndsAt: userRecord.trialEndsAt,
    },
  });
});

router.post('/api/auth/login', (req, res) => {
  const { email } = req.body || {};

  if (!email) {
    return res.status(400).json({
      status: 'error',
      message: 'E-mail é obrigatório.',
    });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const existing = usersDb.get(normalizedEmail);

  return res.status(200).json({
    status: 'success',
    user: existing || {
      name: normalizedEmail.split('@')[0],
      email: normalizedEmail,
      phone: '',
      whatsappConsent: false,
    },
  });
});

// Rota administrativa protegida
router.get('/api/users', requireAdmin, (req, res) => {
  return res.status(200).json({
    status: 'success',
    users: Array.from(usersDb.values()),
  });
});

module.exports = router;