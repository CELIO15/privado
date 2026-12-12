const express = require('express');
const router = express.Router();
const multer = require('multer');
const sharp = require('sharp');
const Tesseract = require('tesseract.js');
const transactionController = require('../controllers/transactionController');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024 // Limite de 5 MB por imagem
  }
});

async function optimizeImageForOcr(buffer) {
  return sharp(buffer)
    .resize({ width: 1200, withoutEnlargement: true })
    .grayscale()
    .png({ compressionLevel: 9 })
    .toBuffer();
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

// Rotas principais de transações
router.get('/', transactionController.listTransactions);
router.post('/', transactionController.createTransaction);
router.delete('/:id', transactionController.deleteTransaction);

// Rota para leitura de comprovante/nota fiscal via OCR
router.post('/scan-receipt', upload.single('receipt'), async (req, res) => {
  try {
    if (!req.file) {
      return res
        .status(400)
        .json({ error: 'Nenhuma imagem de nota fiscal enviada.' });
    }

    const optimizedBuffer = await optimizeImageForOcr(req.file.buffer);

    const { data } = await Tesseract.recognize(optimizedBuffer, 'por', {
      logger: () => {}
    });

    const rawText = (data && data.text ? data.text : '').trim();
    const extractedAmount = extractAmountFromText(rawText);

    return res.status(200).json({
      message: 'Nota fiscal processada com sucesso.',
      filename: req.file.originalname,
      mimetype: req.file.mimetype,
      size: req.file.size,
      extractedAmount,
      rawText
    });
  } catch (error) {
    if (error && error.code === 'LIMIT_FILE_SIZE') {
      return res
        .status(400)
        .json({ error: 'A imagem excede o limite máximo de 5 MB.' });
    }

    console.error('Erro ao processar nota fiscal:', error);
    return res
      .status(500)
      .json({ error: 'Erro interno ao processar a imagem da nota fiscal.' });
  }
});

module.exports = router;