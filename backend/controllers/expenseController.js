const pool = require('../db');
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

    const [insertResult] = await pool.execute(
      'INSERT INTO expenses (amount, description, category, userId) VALUES (?, ?, ?, ?)',
      [amountText, description, finalCategory, request.user.userId]
    );
    const [rows] = await pool.execute(
      'SELECT id, amount, description, category, createdAt FROM expenses WHERE id = ? AND userId = ? LIMIT 1',
      [insertResult.insertId, request.user.userId]
    );
    if (rows.length === 0) {
      return response.status(500).json({ message: 'Internal server error' });
    }
    return response.status(201).json({
      message: categoryMessage || 'Expense added successfully',
      expense: { ...rows[0], categorySource, aiSuggestedCategory: categorySource === 'ai' ? finalCategory : null }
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
    const [result] = await pool.execute(
      'DELETE FROM expenses WHERE id = ? AND userId = ?',
      [expenseId, request.user.userId]
    );
    if (result.affectedRows === 0) {
      return response.status(404).json({ message: 'Expense not found' });
    }
    return response.status(200).json({ message: 'Expense deleted successfully' });
  } catch (error) {
    return sendServerError(response, 'Deleting expense', error);
  }
}

module.exports = { createExpense, getExpenses, deleteExpense, suggestExpenseCategory, getMonthlyInsights };
