const express = require('express');
const router = express.Router();
const pixController = require('../controllers/pixController');

router.get('/config', pixController.getPaymentConfig);
router.post('/create', pixController.createPixCharge);

module.exports = router;