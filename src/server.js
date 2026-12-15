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

const projectRoot = process.cwd();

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

function createTransactionRecord(payload) {
  return {
    id: Date.now(),
    description: payload?.description || 'Lançamento',
    amount: Number(payload?.amount) || 0,
    date: payload?.date || new Date().toISOString().split('T')[0],
    type: payload?.type || 'expense',
    category: payload?.category || 'Outros'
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

    const amount = extractAmountFromText(rawText);
    const date = extractDateFromText(rawText) || new Date().toISOString().split('T')[0];
    const description = extractDescriptionFromText(rawText, uploadedFile.originalname);
    const { category } = inferPurchaseTypeAndCategory(rawText);
    const type = req.body?.type || 'expense';

    const structuredData = {
      description,
      amount: amount ?? 0,
      date,
      type,
      category,
      autoValidated: true
    };

    const shouldAutoSave = req.body?.autoSave === 'true' || req.body?.autoSave === true;
    let savedTransaction = null;

    if (shouldAutoSave && !transactionRoutes) {
      savedTransaction = createTransactionRecord(structuredData);
      memoryTransactions.unshift(savedTransaction);
    }

    return res.status(200).json({
      ok: true,
      autoValidated: true,
      autoSaved: Boolean(savedTransaction),
      fileName: uploadedFile.originalname,
      mimeType: uploadedFile.mimetype,
      size: uploadedFile.size,
      message: rawText
        ? 'Comprovante processado e validado automaticamente.'
        : 'Comprovante recebido; campos preenchidos com valores padrão.',
      data: structuredData,
      transaction: savedTransaction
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
});

server.requestTimeout = 120000;
server.headersTimeout = 125000;