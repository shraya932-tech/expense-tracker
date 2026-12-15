const pool = require('../db');
const { withTransaction } = require('../databaseTransaction');
const { expenseCategories, categorizeExpense, summarizeExpenses } = require('../services/geminiService');

const allowedExpenseCategories = new Set(expenseCategories);
const maximumAmount = 99999999.99;

function sendServerError(response, operation, error) {
  console.error(`${operation} failed:`, error.message);
  return response.status(500).json({ message: 'Internal server error' });
}

async function createExpense(request, response) {
  const body = request.body || {};
  const amountText = typeof body.amount === 'string' ? body.amount.trim() : String(body.amount ?? '');
  const amount = Number(amountText);
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  const category = typeof body.category === 'string' ? body.category.trim() : '';
  if (
    !/^\d+(?:\.\d{1,2})?$/.test(amountText) ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount > maximumAmount ||
    !description ||
    description.length > 500 ||
    (category && !allowedExpenseCategories.has(category))
  ) {
    return response.status(400).json({
      message: 'Enter a positive amount, a description of up to 500 characters, and a valid category.'
    });
  }

  let finalCategory = category;
  let categorySource = 'manual';
  let categoryMessage = '';
  try {
    if (!category) {
      try {
        finalCategory = await categorizeExpense(description);
        categorySource = 'ai';
      } catch (error) {
        finalCategory = 'Other';
        categorySource = 'fallback';
        categoryMessage = error.code === 'GEMINI_RATE_LIMIT'
          ? 'Gemini rate limit reached. The expense was saved as Other; you can edit its category.'
          : 'Gemini AI could not suggest a category. The expense was saved as Other.';
      }
    }

    const expense = await withTransaction(pool, async (connection) => {
      const [insertResult] = await connection.execute(
        'INSERT INTO expenses (amount, description, category, userId) VALUES (?, ?, ?, ?)',
        [amountText, description, finalCategory, request.user.userId]
      );
      const [rows] = await connection.execute(
        'SELECT id, amount, description, category, createdAt FROM expenses WHERE id = ? AND userId = ? LIMIT 1',
        [insertResult.insertId, request.user.userId]
      );
      if (rows.length === 0) {
        throw new Error('Inserted expense could not be retrieved.');
      }
      return rows[0];
    });
    return response.status(201).json({
      message: categoryMessage || 'Expense added successfully',
      expense: { ...expense, categorySource, aiSuggestedCategory: categorySource === 'ai' ? finalCategory : null }
    });
  } catch (error) {
    return sendServerError(response, 'Adding expense', error);
  }

}

async function suggestExpenseCategory(request, response) {
  const description = typeof request.body?.description === 'string' ? request.body.description.trim() : '';
  if (!description || description.length > 500) {
    return response.status(400).json({ message: 'Enter an expense description of up to 500 characters.' });
  }
  try {
    const category = await categorizeExpense(description);
    return response.status(200).json({ category, source: 'ai' });
  } catch (error) {
    const status = error.code === 'GEMINI_RATE_LIMIT' ? 429 : 503;
    return response.status(status).json({
      message: error.message,
      category: null,
      source: 'none'
    });
  }
}

async function getMonthlyInsights(request, response) {
  try {
    const [expenses] = await pool.execute(
      `SELECT description, amount, category, createdAt
       FROM expenses
       WHERE userId = ? AND createdAt >= DATE_FORMAT(CURRENT_TIMESTAMP, '%Y-%m-01')
       ORDER BY createdAt DESC`,
      [request.user.userId]
    );
    const insight = await summarizeExpenses(expenses);
    return response.status(200).json({ insight });
  } catch (error) {
    const status = error.code === 'GEMINI_NOT_CONFIGURED' ? 503 : (error.code === 'GEMINI_RATE_LIMIT' ? 429 : 503);
    return response.status(status).json({ message: error.message || 'Gemini AI is unavailable.' });
  }
}

async function getExpenses(request, response) {
  try {
    const [expenses] = await pool.execute(
      'SELECT id, amount, description, category, createdAt FROM expenses WHERE userId = ? ORDER BY createdAt DESC, id DESC',
      [request.user.userId]
    );
    return response.status(200).json({ expenses });
  } catch (error) {
    return sendServerError(response, 'Fetching expenses', error);
  }
}

async function deleteExpense(request, response) {
  const expenseId = Number(request.params.id);
  if (!Number.isSafeInteger(expenseId) || expenseId < 1 || expenseId > 4294967295) {
    return response.status(400).json({ message: 'Invalid expense id' });
  }

  try {
    const result = await withTransaction(pool, async (connection) => {
      const [expenses] = await connection.execute(
        'SELECT id, userId, amount FROM expenses WHERE id = ? FOR UPDATE',
        [expenseId]
      );
      if (expenses.length === 0 || Number(expenses[0].userId) !== request.user.userId) {
        return { statusCode: 404, message: 'Expense not found' };
      }

      const [deleteResult] = await connection.execute(
        'DELETE FROM expenses WHERE id = ? AND userId = ?',
        [expenseId, request.user.userId]
      );
      if (deleteResult.affectedRows !== 1) {
        throw new Error('The expense could not be deleted.');
      }

      return { statusCode: 200, message: 'Expense deleted successfully' };
    });
    return response.status(result.statusCode).json({ message: result.message });
  } catch (error) {
    return sendServerError(response, 'Deleting expense', error);
  }
}

module.exports = { createExpense, getExpenses, deleteExpense, suggestExpenseCategory, getMonthlyInsights };
