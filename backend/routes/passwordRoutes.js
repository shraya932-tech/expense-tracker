const express = require('express');
const {
  forgotPassword,
  validateResetRequest,
  resetPassword
} = require('../controllers/passwordController');

const router = express.Router();

router.post('/forgotpassword', forgotPassword);
router.get('/resetpassword/:id/validate', validateResetRequest);
router.post('/resetpassword/:id', resetPassword);

module.exports = router;
