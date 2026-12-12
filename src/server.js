const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const multer = require('multer');

function findExistingPath(candidates) {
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
  return path.normalize(candidates[0]);
}

function resolveRoutePath(routeFile) {
  const cleanName = routeFile
    .replace(/^\.\/+/, '')
    .replace(/^src\/+/i, '');

  const projectRoot = path.basename(__dirname) === 'src'
    ? path.resolve(__dirname, '..')
    : __dirname;

  const candidates = [
    path.join(__dirname, cleanName),
    path.join(projectRoot, 'src', cleanName),
    path.join(projectRoot, cleanName)
  ];

  return findExistingPath(candidates);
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

const projectRoot = path.basename(__dirname) === 'src'
  ? path.resolve(__dirname, '..')
  : __dirname;

const frontendDir = findExistingPath([
  path.join(projectRoot, 'frontend'),
  path.join(__dirname, 'frontend'),
  path.join(__dirname, '../frontend')
]);

// Upload em memória para receber comprovantes via FormData (campo "receipt")
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 } // 15 MB
});

// Armazenamento em memória caso as rotas de transações não persistam sozinhas
const memoryTransactions = [];

function setNoCacheHeaders(res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
}

// Middlewares globais
app.use(cors());
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// Evita 404 ruidoso de favicon
app.get('/favicon.ico', (req, res) => {
  res.status(204).end();
});

// Arquivos estáticos do frontend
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

// Rotas da API (se existirem nos arquivos de rotas)
if (userRoutes) app.use('/api/users', userRoutes);
if (transactionRoutes) app.use('/api/transactions', transactionRoutes);
if (planRoutes) app.use('/api/plans', planRoutes);
if (subscriptionRoutes) app.use('/api/subscriptions', subscriptionRoutes);

// Fallback seguro para /api/transactions caso transactionRoutes não esteja ativo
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

// Endpoint de leitura/escaneamento de comprovante
function handleReceiptScan(req, res) {
  if (!req.file) {
    return res.status(400).json({ error: 'Nenhum arquivo de comprovante foi enviado.' });
  }

  return res.json({
    ok: true,
    fileName: req.file.originalname,
    mimeType: req.file.mimetype,
    size: req.file.size,
    message: 'Comprovante recebido com sucesso.',
    data: {
      description: '',
      amount: null,
      date: null
    }
  });
}

app.post('/api/ocr', upload.single('receipt'), handleReceiptScan);
app.post('/api/scan-receipt', upload.single('receipt'), handleReceiptScan);
app.post('/api/receipts/scan', upload.single('receipt'), handleReceiptScan);

// Rota principal servindo o index.html atualizado
app.get('/', (req, res) => {
  setNoCacheHeaders(res);
  res.sendFile(path.join(frontendDir, 'index.html'));
});

// Tratamento centralizado de erros (incluindo Multer)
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