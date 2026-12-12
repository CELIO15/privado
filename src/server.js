const express = require('express');
const cors = require('cors');
const path = require('path');
const multer = require('multer');

// Rota principal de utilizadores
const userRoutes = require('./routes/userRoutes');

// Helper para carregar rotas opcionais sem travar se o ficheiro ainda não existir
function tryRequireRoute(routePath) {
  try {
    return require(routePath);
  } catch (err) {
    if (err.code === 'MODULE_NOT_FOUND') {
      console.warn(`Aviso: rota "${routePath}" ainda não encontrada, a ignorar por agora.`);
      return null;
    }
    throw err;
  }
}

const transactionRoutes = tryRequireRoute('./routes/transactionRoutes');
const planRoutes = tryRequireRoute('./routes/planRoutes');
const subscriptionRoutes = tryRequireRoute('./routes/subscriptionRoutes');

const app = express();
const PORT = process.env.PORT || 3000;

const frontendDir = path.join(__dirname, '..', 'frontend');

// Upload em memória para receber o comprovante
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 } // 15MB
});

// Middlewares globais
app.use(cors());
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// Evita erro 404 do favicon quando não há ícone configurado
app.get('/favicon.ico', (req, res) => {
  res.status(204).end();
});

// Ficheiros estáticos do frontend (index.html, styles.css, script.js)
app.use(express.static(frontendDir));

// Rotas da API
app.use('/api/users', userRoutes);
if (transactionRoutes) app.use('/api/transactions', transactionRoutes);
if (planRoutes) app.use('/api/plans', planRoutes);
if (subscriptionRoutes) app.use('/api/subscriptions', subscriptionRoutes);

// Rotas para leitura/escaneamento de comprovante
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

// Rota principal
app.get('/', (req, res) => {
  res.sendFile(path.join(frontendDir, 'index.html'));
});

// Tratamento de erros (incluindo erros do multer)
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: `Erro no upload do arquivo: ${err.message}` });
  }
  console.error(err.stack);
  res.status(500).json({ error: 'Erro interno no servidor' });
});

// Inicialização do servidor com tempo limite maior para processamento de comprovantes
const server = app.listen(PORT, () => {
  console.log(`Servidor a correr em http://localhost:${PORT}`);
});

server.requestTimeout = 120000; // 2 minutos
server.headersTimeout = 125000;