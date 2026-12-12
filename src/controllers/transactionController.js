const supabase = require('../database');
const sharp = require('sharp');
const Tesseract = require('tesseract.js');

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

function extractAmountFromText(text) {
  if (!text) return null;

  // Procura padrões como "R$ 45,90", "TOTAL: 120,00" ou valores decimais com vírgula/ponto
  const currencyMatches = [
    ...text.matchAll(
      /(?:R\$\s*|TOTAL\s*:?\s*)(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}|\d+\.\d{2})/gi
    )
  ];

  const candidatePool =
    currencyMatches.length > 0
      ? currencyMatches.map((m) => m[1])
      : [...text.matchAll(/\b(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})\b/g)].map(
          (m) => m[1]
        );

  const parsedValues = candidatePool
    .map((raw) => {
      const normalized =
        raw.includes(',') && raw.includes('.')
          ? raw.replace(/\./g, '').replace(',', '.')
          : raw.replace(',', '.');
      return Number.parseFloat(normalized);
    })
    .filter((value) => Number.isFinite(value) && value > 0);

  if (parsedValues.length === 0) return null;
  return Math.max(...parsedValues);
}

async function processReceipt(req, res) {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'Nenhuma imagem de comprovante foi enviada.' });
    }

    const processedBuffer = await sharp(req.file.buffer)
      .rotate()
      .resize({ width: 1200, withoutEnlargement: true })
      .grayscale()
      .png({ compressionLevel: 9 })
      .toBuffer();

    const { data: ocrData } = await Tesseract.recognize(processedBuffer, 'por', {
      logger: () => {}
    });

    const rawText = (ocrData && ocrData.text ? ocrData.text : '').trim();
    const extractedAmount = extractAmountFromText(rawText);

    const description = `Comprovante - ${req.file.originalname}`;
    const amount = extractedAmount ?? 0;
    const type = 'despesa';
    const category = 'Outros';
    const date = new Date().toISOString().split('T')[0];

    const { data: insertedData, error } = await supabase
      .from('transactions')
      .insert([{ description, amount, type, category, date }])
      .select();

    if (error) throw error;

    return res.status(201).json({
      message: 'Comprovante processado e transação salva com sucesso.',
      transaction: insertedData[0],
      extracted: {
        description,
        amount: extractedAmount,
        date
      },
      rawText
    });
  } catch (err) {
    console.error('Erro ao processar comprovante:', err);
    return res.status(500).json({ error: 'Erro ao processar e salvar a imagem do comprovante.' });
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