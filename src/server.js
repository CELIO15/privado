const express = require('express');
const cors = require('cors');
const path = require('path');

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

// Middlewares globais
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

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

// Rota principal
app.get('/', (req, res) => {
  res.sendFile(path.join(frontendDir, 'index.html'));
});

// Tratamento de erros
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Erro interno no servidor' });
});

// Inicialização do servidor
app.listen(PORT, () => {
  console.log(`Servidor a correr em http://localhost:${PORT}`);
});