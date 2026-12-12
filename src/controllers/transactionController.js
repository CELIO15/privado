const supabase = require('../database');

async function listTransactions(req, res) {
  try {
    const { data, error } = await supabase
      .from('transactions')
      .select('*')
      .order('date', { ascending: false });

    if (error) throw error;

    return res.status(200).json({ transactions: data || [] });
  } catch (err) {
    console.error('Erro ao listar transações:', err);
    return res.status(500).json({ error: 'Erro interno ao listar transações.' });
  }
}

async function createTransaction(req, res) {
  try {
    const { description, amount, type, category, date, installments } = req.body;

    if (!description || amount === undefined) {
      return res.status(400).json({ error: 'Descrição e valor são obrigatórios.' });
    }

    const { data, error } = await supabase
      .from('transactions')
      .insert([{ description, amount, type, category, date, installments }])
      .select();

    if (error) throw error;

    return res.status(201).json({
      message: 'Transação criada com sucesso.',
      data: data[0]
    });
  } catch (err) {
    console.error('Erro ao criar transação:', err);
    return res.status(500).json({ error: 'Erro interno ao criar transação.' });
  }
}

async function processReceipt(req, res) {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'Nenhuma imagem de comprovante foi enviada.' });
    }

    const processedBuffer = await sharp(req.file.buffer)
      .rotate()
      .resize({ width: 1600, withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toBuffer();

    return res.status(200).json({
      message: 'Imagem recebida e otimizada no servidor.',
      sizeBytes: processedBuffer.length,
      extracted: {
        description: '',
        amount: null,
        date: ''
      }
    });
  } catch (err) {
    console.error('Erro ao processar comprovante:', err);
    return res.status(500).json({ error: 'Erro ao processar a imagem do comprovante.' });
  }
}

async function deleteTransaction(req, res) {
  try {
    const { id } = req.params;

    const { error } = await supabase
      .from('transactions')
      .delete()
      .eq('id', id);

    if (error) throw error;

    return res.status(200).json({ message: 'Transação removida.', id });
  } catch (err) {
    console.error('Erro ao excluir transação:', err);
    return res.status(500).json({ error: 'Erro interno ao excluir transação.' });
  }
}

module.exports = {
  listTransactions,
  createTransaction,
  processReceipt,
  deleteTransaction
};