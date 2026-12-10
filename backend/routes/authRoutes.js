const express = require('express');
const { signup, login, currentUser, logout } = require('../controllers/authController');
const { authenticate } = require('../middleware/authMiddleware');

const router = express.Router();

router.post('/signup', signup);
router.post('/login', login);
router.get('/me', authenticate, currentUser);
router.post('/logout', logout);

module.exports = router;
