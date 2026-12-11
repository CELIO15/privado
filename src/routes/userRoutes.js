const express = require('express');
const router = express.Router();
const userController = require('../controllers/userController');

// Middleware para verificar se o usuário é administrador
// Adapte a forma como o usuário vem na requisição (ex.: req.user, req.session.user ou cabeçalho/body)
function requireAdmin(req, res, next) {
  const currentUser = req.user || req.session?.user || req.body?.user || {};
  const isAdmin =
    currentUser.role === 'admin' ||
    currentUser.is_admin === true ||
    currentUser.isAdmin === true ||
    req.headers['x-user-role'] === 'admin';

  if (!isAdmin) {
    return res.status(403).json({
      error: 'Acesso negado. Apenas o administrador pode realizar esta ação.'
    });
  }

  return next();
}

// Rotas públicas de autenticação/acesso
router.post('/register', userController.register);
router.post('/login', userController.login);

// Exemplo de rota restrita apenas ao administrador:
// Quando você criar o método (ex.: userController.updateAdminSettings ou similar),
// basta descomentar e apontar para a função desejada:
// router.put('/admin/settings', requireAdmin, userController.updateAdminSettings);

module.exports = router;