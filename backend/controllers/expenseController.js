const pool = require('../db');

const expenseCategories = new Set([
  'Food',
  'Petrol',
  'Salary',
  'Shopping',
  'Travel',
  'Entertainment',
  'Bills',
  'Healthcare',
  'Education',
  'Other'
]);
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
  const category = body.category;
  if (
    !/^\d+(?:\.\d{1,2})?$/.test(amountText) ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount > maximumAmount ||
    !description ||
    description.length > 500 ||
    typeof category !== 'string' ||
    !expenseCategories.has(category)
  ) {
    return response.status(400).json({
      message: 'Enter a positive amount, a description of up to 500 characters, and a valid category.'
    });
  }

  try {
    const [insertResult] = await pool.execute(
      'INSERT INTO expenses (amount, description, category, userId) VALUES (?, ?, ?, ?)',
      [amountText, description, category, request.user.userId]
    );
    const [rows] = await pool.execute(
      'SELECT id, amount, description, category, createdAt FROM expenses WHERE id = ? AND userId = ? LIMIT 1',
      [insertResult.insertId, request.user.userId]
    );
    if (rows.length === 0) {
      return response.status(500).json({ message: 'Internal server error' });
    }
    return response.status(201).json({
      message: 'Expense added successfully',
      expense: rows[0]
    });
  } catch (error) {
    return sendServerError(response, 'Adding expense', error);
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

module.exports = { createExpense, getExpenses, deleteExpense };
