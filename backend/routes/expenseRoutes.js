const express = require('express');
const { authenticate } = require('../middleware/authMiddleware');
const { createExpense, getExpenses, deleteExpense } = require('../controllers/expenseController');

const router = express.Router();

router.use(authenticate);
router.get('/', getExpenses);
router.post('/', createExpense);
router.delete('/:id', deleteExpense);

module.exports = router;
