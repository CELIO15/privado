const express = require('express');
const router = express.Router();

let transactionsDb = [];
const subscriptions = new Map();
const usersDb = new Map();

// ==================== ROTAS DE TRANSAÇÕES ====================
router.get('/api/transactions', (req, res) => {
  return res.status(200).json({
    status: 'success',
    transactions: transactionsDb,
  });
});

router.post('/api/transactions', (req, res) => {
  const { description, amount, date, type, category, installments } = req.body || {};
  const numericAmount = Number(amount);

  if (!description || !Number.isFinite(numericAmount) || numericAmount <= 0) {
    return res.status(400).json({
      status: 'error',
      message: 'Descrição e valor válido são obrigatórios.',
    });
  }

  const newTx = {
    id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    description: String(description).trim(),
    amount: numericAmount,
    date: date || new Date().toISOString().split('T')[0],
    type: type || 'expense',
    category: category || 'Outros',
    installments: Number(installments) > 0 ? Number(installments) : 1,
    createdAt: new Date().toISOString(),
  };

  transactionsDb.unshift(newTx);

  return res.status(201).json({
    status: 'success',
    data: newTx,
  });
});

router.delete('/api/transactions/:id', (req, res) => {
  const { id } = req.params;
  const initialLength = transactionsDb.length;
  transactionsDb = transactionsDb.filter((t) => String(t.id) !== String(id));

  if (transactionsDb.length === initialLength) {
    return res.status(404).json({
      status: 'error',
      message: 'Transação não encontrada.',
    });
  }

  return res.status(200).json({
    status: 'success',
    message: 'Transação excluída com sucesso.',
  });
});

// ==================== ROTAS DE ASSINATURA E PIX ====================
router.post('/api/subscription/trial', (req, res) => {
  const {
    email,
    phone,
    whatsappConsent,
    planStatus,
    trialStartedAt,
    trialEndsAt,
    trialEdsAt,
  } = req.body || {};

  const identifier = String(email || phone || 'anonymous').trim().toLowerCase();
  const nowIso = new Date().toISOString();
  const defaultEndIso = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const resolvedEnd = trialEndsAt || trialEdsAt || defaultEndIso;

  const subsData = {
    email: email ? String(email).trim().toLowerCase() : null,
    phone: phone ? String(phone).replace(/\D/g, '') : null,
    planStatus: planStatus || 'trial_7_days',
    trialStartedAt: trialStartedAt || nowIso,
    trialEndsAt: resolvedEnd,
    whatsappConsent: Boolean(whatsappConsent),
    whatsappConsentAt: whatsappConsent ? nowIso : null,
    alertScheduledDays: {
      trialReminder: 6,
      renewalReminderBeforeDays: 3,
    },
    updatedAt: nowIso,
  };

  subscriptions.set(identifier, subsData);

  return res.status(200).json({
    status: 'success',
    message: 'Período de teste de 7 dias ativado com sucesso.',
    subscription: subsData,
  });
});

router.post('/api/subscription/pix', (req, res) => {
  const { planType, email } = req.body || {};
  const normalizedPlan = planType === 'annual' ? 'annual' : 'monthly';

  return res.status(200).json({
    status: 'success',
    message: `Checkout PIX gerado para o plano ${normalizedPlan}.`,
    payload: {
      planType: normalizedPlan,
      email: email ? String(email).trim().toLowerCase() : null,
      pixKey: '00020126360014BR.GOV.BCB.PIX0114seu_pix_aqui',
      amount: normalizedPlan === 'annual' ? '299.90' : '29.90',
      expiresInMinutes: 30,
    },
  });
});

router.post('/api/pix/checkout', (req, res) => {
  const { planType, email, phone, whatsappConsent } = req.body || {};
  const normalizedPlan = planType === 'annual' ? 'annual' : 'monthly';

  return res.status(200).json({
    status: 'success',
    message: `Dados PIX gerados para o plano ${normalizedPlan}.`,
    payload: {
      planType: normalizedPlan,
      email: email ? String(email).trim().toLowerCase() : null,
      phone: phone ? String(phone).replace(/\D/g, '') : null,
      whatsappConsent: Boolean(whatsappConsent),
      pixKey: '00020126360014BR.GOV.BCB.PIX0114seu_pix_aqui',
      amount: normalizedPlan === 'annual' ? '299.90' : '29.90',
      expiresInMinutes: 30,
    },
  });
});

router.get('/api/subscription/status/:email', (req, res) => {
  const identifier = String(req.params.email || '').trim().toLowerCase();
  const data = subscriptions.get(identifier) || { planStatus: 'free' };

  return res.status(200).json({
    status: 'success',
    subscription: data,
  });
});

// ==================== ROTAS DE USUÁRIO ====================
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
  const userRecord = {
    name: String(name).trim(),
    email: normalizedEmail,
    phone: phone ? String(phone).replace(/\D/g, '') : '',
    whatsappConsent: Boolean(whatsappConsent),
    whatsappConsentAt: whatsappConsent ? whatsappConsentAt || new Date().toISOString() : null,
    trialEndsAt: trialEndsAt || new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    updatedAt: new Date().toISOString(),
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

module.exports = router;