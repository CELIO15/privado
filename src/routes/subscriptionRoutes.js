const express = require('express');
const router = express.Router();
const subscriptionController = require('../controllers/subscriptionController');

router.get('/plans', subscriptionController.getPlans);
router.post('/trial', subscriptionController.startTrial);
router.post('/', subscriptionController.createSubscription);
router.get('/status/:userId', subscriptionController.getSubscriptionStatus);
router.post('/cancel', subscriptionController.cancelSubscription);

module.exports = router;