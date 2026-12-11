const register = (req, res) => {
  try {
    const { name, email, password } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        error: 'Nome, e-mail e palavra-passe são obrigatórios.',
      });
    }

    return res.status(201).json({
      message: 'Utilizador registado com sucesso.',
      user: { name, email },
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Erro ao registar utilizador.' });
  }
};

const login = (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        error: 'E-mail e palavra-passe são obrigatórios.',
      });
    }

    return res.status(200).json({
      message: 'Sessão iniciada com sucesso.',
      user: { email },
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Erro ao iniciar sessão.' });
  }
};

module.exports = {
  register,
  login,
};