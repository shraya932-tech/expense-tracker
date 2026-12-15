const express = require('express');
const { authenticate } = require('../middleware/authMiddleware');
const { createPremiumOrder, verifyPremiumOrder } = require('../controllers/paymentController');

const router = express.Router();

router.use(authenticate);
router.post('/orders', createPremiumOrder);
router.post('/orders/:orderId/verify', verifyPremiumOrder);

module.exports = router;
