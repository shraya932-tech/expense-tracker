const pool = require('../db');
const { withTransaction } = require('../databaseTransaction');
const { expenseCategories, categorizeExpense, summarizeExpenses } = require('../services/geminiService');

const allowedExpenseCategories = new Set(expenseCategories);
const supportedExpensePageLimits = new Set([5, 10, 25, 50, 100]);
const maximumAmount = 99999999.99;
const defaultExpensePageLimit = 10;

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
  const pageText = request.query?.page;
  const requestedPage = pageText === undefined ? 1 : Number(pageText);
  const limitText = request.query?.limit;
  const requestedLimit = limitText === undefined ? defaultExpensePageLimit : Number(limitText);
  if (
    (pageText !== undefined && (typeof pageText !== 'string' || !/^[1-9]\d*$/.test(pageText))) ||
    !Number.isSafeInteger(requestedPage) ||
    requestedPage < 1 ||
    (limitText !== undefined && (
      typeof limitText !== 'string' ||
      !/^(?:5|10|25|50|100)$/.test(limitText)
    )) ||
    !supportedExpensePageLimits.has(requestedLimit)
  ) {
    return response.status(400).json({
      message: 'Page must be a positive integer and limit must be one of 5, 10, 25, 50, or 100.'
    });
  }

  try {
    const [totals] = await pool.execute(
      'SELECT COUNT(*) AS totalExpenses, COALESCE(SUM(amount), 0) AS totalAmount FROM expenses WHERE userId = ?',
      [request.user.userId]
    );
    const totalExpenses = Number(totals[0].totalExpenses);
    const totalPages = Math.ceil(totalExpenses / requestedLimit);
    const currentPage = totalPages === 0 ? 1 : Math.min(requestedPage, totalPages);
    const offset = (currentPage - 1) * requestedLimit;
    const [expenses] = await pool.execute(
      `SELECT id, amount, description, category, createdAt
       FROM expenses
       WHERE userId = ?
       ORDER BY createdAt DESC, id DESC
       LIMIT ? OFFSET ?`,
      [request.user.userId, requestedLimit, offset]
    );
    const hasNextPage = currentPage < totalPages;
    const hasPreviousPage = currentPage > 1;
    return response.status(200).json({
      expenses,
      totalAmount: String(totals[0].totalAmount),
      pagination: {
        currentPage,
        totalPages,
        totalExpenses,
        limit: requestedLimit,
        hasNextPage,
        hasPreviousPage,
        nextPage: hasNextPage ? currentPage + 1 : null,
        previousPage: hasPreviousPage ? currentPage - 1 : null
      }
    });
  } catch (error) {
    return sendServerError(response, 'Fetching expenses', error);
  }
}

async function getExpenseReport(request, response) {
  const { start, end } = request.query || {};
  const startEpoch = typeof start === 'string' && /^\d+$/.test(start) ? Number(start) : NaN;
  const endEpoch = typeof end === 'string' && /^\d+$/.test(end) ? Number(end) : NaN;
  if (
    !Number.isSafeInteger(startEpoch) ||
    !Number.isSafeInteger(endEpoch) ||
    startEpoch >= endEpoch
  ) {
    return response.status(400).json({ message: 'A valid report date range is required.' });
  }

  try {
    const [expenses] = await pool.execute(
      `SELECT id, amount, description, category, createdAt
       FROM expenses
       WHERE userId = ? AND createdAt >= FROM_UNIXTIME(?) AND createdAt < FROM_UNIXTIME(?)
       ORDER BY createdAt DESC, id DESC`,
      [request.user.userId, startEpoch, endEpoch]
    );
    return response.status(200).json({ expenses });
  } catch (error) {
    return sendServerError(response, 'Fetching expense report', error);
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

module.exports = {
  createExpense,
  getExpenses,
  getExpenseReport,
  deleteExpense,
  suggestExpenseCategory,
  getMonthlyInsights
};
