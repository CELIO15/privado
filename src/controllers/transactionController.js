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

  const currencyMatches = [
    ...text.matchAll(
      /(?:R\$\s*|TOTAL\s*:?\s*|VALOR\s*(?:TOTAL|PAGO)?\s*:?\s*)(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}|\d+\.\d{2})/gi
    )
  ];

  const candidatePool =
    currencyMatches.length > 0
      ? currencyMatches.map((m) => m[1])
      : [...text.matchAll(/\b(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}|\d+\.\d{2})\b/g)].map(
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

function extractDateFromText(text) {
  if (!text) return null;

  const brMatch = text.match(/\b(\d{2})[/-](\d{2})[/-](\d{4})\b/);
  if (brMatch) {
    const [, day, month, year] = brMatch;
    return `${year}-${month}-${day}`;
  }

  const isoMatch = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (isoMatch) {
    return isoMatch[0];
  }

  return null;
}

function extractDescriptionFromText(text, fallbackFilename) {
  const defaultDesc = `Comprovante - ${fallbackFilename}`;
  if (!text) return defaultDesc;

  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length >= 3);

  const candidate = lines.find(
    (line) =>
      !/^(comprovante|pix|transferencia|transferência|pagamento|valor|total|data|hora)\b/i.test(line) &&
      !/^\d+([.,]\d+)?$/.test(line)
  );

  return candidate ? candidate.slice(0, 80) : defaultDesc;
}

async function runOcrWithFallback(fileBuffer) {
  const baseBuffer = await sharp(fileBuffer)
    .rotate()
    .resize({ width: 1600, withoutEnlargement: false })
    .grayscale()
    .normalize()
    .png({ compressionLevel: 6 })
    .toBuffer();

  const primaryResult = await Tesseract.recognize(baseBuffer, 'por', {
    logger: () => {}
  });
  const primaryText = (primaryResult?.data?.text || '').trim();

  if (primaryText.length > 0) {
    return primaryText;
  }

  const invertedBuffer = await sharp(baseBuffer).negate().toBuffer();
  const fallbackResult = await Tesseract.recognize(invertedBuffer, 'por', {
    logger: () => {}
  });

  return (fallbackResult?.data?.text || '').trim();
}

async function processReceipt(req, res) {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'Nenhuma imagem de comprovante foi enviada.' });
    }

    const rawText = await runOcrWithFallback(req.file.buffer);
    console.log('[processReceipt] rawText:', rawText);

    const extractedAmount = extractAmountFromText(rawText);
    const extractedDate = extractDateFromText(rawText);
    const description = extractDescriptionFromText(rawText, req.file.originalname);

    const amount = extractedAmount ?? 0;
    const type = 'despesa';
    const category = 'Outros';
    const date = extractedDate || new Date().toISOString().split('T')[0];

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