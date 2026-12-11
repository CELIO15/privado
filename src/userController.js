const register = (req, res) => {
  res.status(201).json({ message: 'Usuário registrado com sucesso' });
};

const login = (req, res) => {
  res.status(200).json({ message: 'Login realizado com sucesso' });
};

module.exports = {
  register,
  login,
};