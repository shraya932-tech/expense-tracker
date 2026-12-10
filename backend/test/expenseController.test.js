const assert = require('node:assert/strict');
const test = require('node:test');
const pool = require('../db');
const { createExpense, getExpenses, deleteExpense } = require('../controllers/expenseController');

async function callHandler(handler, { body = {}, params = {}, user = { userId: 17 } } = {}) {
  const result = { statusCode: 200, body: undefined };
  const response = {
    status(code) {
      result.statusCode = code;
      return this;
    },
    json(payload) {
      result.body = payload;
      return this;
    }
  };
  await handler({ body, params, user }, response);
  return result;
}

function mockQueries(implementation) {
  const originalExecute = pool.execute;
  pool.execute = implementation;
  return () => { pool.execute = originalExecute; };
}

test('expense creation validates input and uses the authenticated user id', async () => {
  const queries = [];
  const restore = mockQueries(async (sql, values) => {
    queries.push({ sql, values });
    if (sql.startsWith('INSERT')) return [{ insertId: 31 }];
    return [[{
      id: 31,
      amount: '25.50',
      description: 'Lunch',
      category: 'Food',
      createdAt: new Date('2026-12-10T08:30:00Z')
    }]];
  });
  try {
    const invalid = await callHandler(createExpense, {
      body: { amount: 0, description: 'Lunch', category: 'Food' }
    });
    assert.equal(invalid.statusCode, 400);
    assert.equal(queries.length, 0);

    const result = await callHandler(createExpense, {
      body: { amount: '25.50', description: ' Lunch ', category: 'Food', userId: 999 }
    });
    assert.equal(result.statusCode, 201);
    assert.equal(result.body.expense.id, 31);
    assert.deepEqual(queries[0].values, ['25.50', 'Lunch', 'Food', 17]);
    assert.match(queries[0].sql, /VALUES\s*\(\?,\s*\?,\s*\?,\s*\?\)/);
    assert.deepEqual(queries[1].values, [31, 17]);
  } finally {
    restore();
  }
});

test('expense fetch is scoped to the authenticated user', async () => {
  let query;
  const restore = mockQueries(async (sql, values) => {
    query = { sql, values };
    return [[{ id: 4, amount: '12.00', description: 'Bus', category: 'Travel', createdAt: new Date() }]];
  });
  try {
    const result = await callHandler(getExpenses, { user: { userId: 22 } });
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.expenses.length, 1);
    assert.match(query.sql, /WHERE userId = \?/);
    assert.deepEqual(query.values, [22]);
  } finally {
    restore();
  }
});

test('expense deletion only targets the authenticated user and reports missing records', async () => {
  const queries = [];
  let affectedRows = 1;
  const restore = mockQueries(async (sql, values) => {
    queries.push({ sql, values });
    return [{ affectedRows }];
  });
  try {
    const deleted = await callHandler(deleteExpense, { params: { id: '31' }, user: { userId: 22 } });
    assert.equal(deleted.statusCode, 200);
    assert.deepEqual(queries[0].values, [31, 22]);
    assert.match(queries[0].sql, /WHERE id = \? AND userId = \?/);

    affectedRows = 0;
    const missing = await callHandler(deleteExpense, { params: { id: '31' }, user: { userId: 99 } });
    assert.equal(missing.statusCode, 404);

    const invalid = await callHandler(deleteExpense, { params: { id: 'not-an-id' } });
    assert.equal(invalid.statusCode, 400);
  } finally {
    restore();
  }
});
