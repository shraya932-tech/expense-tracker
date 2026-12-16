const express = require('express');
const { authenticate } = require('../middleware/authMiddleware');
const {
  createExpense,
  getExpenses,
  updateExpenseNote,
  getExpenseReport,
  deleteExpense,
  suggestExpenseCategory,
  getMonthlyInsights
} = require('../controllers/expenseController');

const router = express.Router();

router.use(authenticate);
router.get('/', getExpenses);
router.get('/report', getExpenseReport);
router.post('/suggest-category', suggestExpenseCategory);
router.get('/insights/monthly', getMonthlyInsights);
router.post('/', createExpense);
router.patch('/:id', updateExpenseNote);
router.delete('/:id', deleteExpense);

module.exports = router;
