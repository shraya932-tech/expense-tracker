const express = require('express');
const { authenticate, requirePremium } = require('../middleware/authMiddleware');
const { getLeaderboard } = require('../controllers/premiumController');

const router = express.Router();

router.use(authenticate, requirePremium);
router.get('/leaderboard', getLeaderboard);

module.exports = router;
