const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const Tesseract = require('tesseract.js');

const projectRoot = path.basename(__dirname) === 'src'
  ? path.resolve(__dirname, '..')
  : __dirname;

function resolveRoutePath(routeFile) {
  const cleanName = routeFile
    .replace(/^\.\/+/, '')
    .replace(/^src\/+/i, '');

  const candidates = [
    path.join(projectRoot, 'src', cleanName),
    path.join(projectRoot, cleanName)
  ];

  for (const candidate of candidates) {
    const normalized = path.normalize(candidate);
    if (
      fs.existsSync(normalized) ||
      fs.existsSync(`${normalized}.js`) ||
      fs.existsSync(path.join(normalized, 'index.js'))
    ) {
      return normalized;
    }
  }

  return path.normalize(path.join(projectRoot, cleanName));
}

function tryRequireRoute(routeFile) {
  const resolvedPath = resolveRoutePath(routeFile);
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

const userRoutes = tryRequireRoute('./routes/userRoutes');
const transactionRoutes = tryRequireRoute('./routes/transactionRoutes');
const planRoutes = tryRequireRoute('./routes/planRoutes');
const subscriptionRoutes = tryRequireRoute('./routes/subscriptionRoutes');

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

function extractDescriptionFromText(text, fallbackName) {
  if (!text) return fallbackName || 'Comprovante';
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 3);
  return lines[0] || fallbackName || 'Comprovante';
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

app.get('/api/transactions', (req, res, next) => {
  if (transactionRoutes) return next();
  return res.json(memoryTransactions);
});

app.post('/api/transactions', (req, res, next) => {
  if (transactionRoutes) return next();
  const item = {
    id: Date.now(),
    description: req.body?.description || 'Lançamento',
    amount: Number(req.body?.amount) || 0,
    date: req.body?.date || new Date().toISOString().split('T')[0],
    type: req.body?.type || 'expense',
    category: req.body?.category || 'Outros'
  };
  memoryTransactions.unshift(item);
  return res.status(201).json({ ok: true, data: item });
});

app.delete('/api/transactions/:id', (req, res, next) => {
  if (transactionRoutes) return next();
  const idx = memoryTransactions.findIndex((t) => String(t.id) === String(req.params.id));
  if (idx !== -1) memoryTransactions.splice(idx, 1);
  return res.json({ ok: true });
});

async function handleReceiptScan(req, res) {
  if (!req.file) {
    return res.status(400).json({ error: 'Nenhum arquivo de comprovante foi enviado.' });
  }

  try {
    let rawText = '';
    if (req.file.mimetype && req.file.mimetype.startsWith('image/')) {
      const { data } = await Tesseract.recognize(req.file.buffer, 'por+eng');
      rawText = (data?.text || '').trim();
    }

    const amount = extractAmountFromText(rawText);
    const date = extractDateFromText(rawText);
    const description = extractDescriptionFromText(rawText, req.file.originalname);

    return res.json({
      ok: true,
      fileName: req.file.originalname,
      mimeType: req.file.mimetype,
      size: req.file.size,
      rawText,
      message: rawText
        ? 'Comprovante processado com sucesso.'
        : 'Comprovante recebido, mas nenhum texto legível foi identificado.',
      data: {
        description,
        amount,
        date
      }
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

app.post('/api/ocr', upload.single('receipt'), handleReceiptScan);
app.post('/api/scan-receipt', upload.single('receipt'), handleReceiptScan);
app.post('/api/receipts/scan', upload.single('receipt'), handleReceiptScan);

app.get('/', (req, res) => {
  setNoCacheHeaders(res);
  res.sendFile(path.join(frontendDir, 'index.html'));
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
});

server.requestTimeout = 120000;
server.headersTimeout = 125000;