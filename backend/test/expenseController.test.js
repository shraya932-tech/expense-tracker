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

function mockConnection(implementation) {
  const originalGetConnection = pool.getConnection;
  const connection = {
    events: [],
    async beginTransaction() {
      this.events.push('begin');
    },
    async execute(sql, values) {
      this.events.push({ sql, values });
      return implementation(sql, values);
    },
    async commit() {
      this.events.push('commit');
    },
    async rollback() {
      this.events.push('rollback');
    },
    release() {
      this.events.push('release');
    }
  };
  pool.getConnection = async () => connection;
  return {
    connection,
    restore() {
      pool.getConnection = originalGetConnection;
    }
  };
}

test('expense creation validates input and uses the authenticated user id', async () => {
  const mock = mockConnection(async (sql, values) => {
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
    assert.deepEqual(mock.connection.events, []);

    const result = await callHandler(createExpense, {
      body: { amount: '25.50', description: ' Lunch ', category: 'Food', userId: 999 }
    });
    assert.equal(result.statusCode, 201);
    assert.equal(result.body.expense.id, 31);
    const queries = mock.connection.events.filter((event) => typeof event === 'object');
    assert.deepEqual(queries[0].values, ['25.50', 'Lunch', 'Food', 17]);
    assert.match(queries[0].sql, /VALUES\s*\(\?,\s*\?,\s*\?,\s*\?\)/);
    assert.deepEqual(queries[1].values, [31, 17]);
    assert.deepEqual(mock.connection.events.map((event) => typeof event === 'string' ? event : 'query'), [
      'begin', 'query', 'query', 'commit', 'release'
    ]);
  } finally {
    mock.restore();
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
  let expense = { id: 31, userId: 22, amount: '25.50' };
  const mock = mockConnection(async (sql, values) => {
    queries.push({ sql, values });
    if (sql.startsWith('SELECT')) return [[expense].filter(Boolean)];
    if (sql.startsWith('DELETE')) {
      expense = null;
      return [{ affectedRows: 1 }];
    }
    return [[]];
  });
  try {
    const deleted = await callHandler(deleteExpense, { params: { id: '31' }, user: { userId: 22 } });
    assert.equal(deleted.statusCode, 200);
    assert.deepEqual(queries[0].values, [31]);
    assert.match(queries[0].sql, /FOR UPDATE/);
    assert.deepEqual(queries[1].values, [31, 22]);
    assert.match(queries[1].sql, /WHERE id = \? AND userId = \?/);
    assert.ok(mock.connection.events.includes('commit'));

    expense = null;
    const missing = await callHandler(deleteExpense, { params: { id: '31' }, user: { userId: 99 } });
    assert.equal(missing.statusCode, 404);

    expense = { id: 31, userId: 22, amount: '25.50' };
    const unauthorized = await callHandler(deleteExpense, { params: { id: '31' }, user: { userId: 99 } });
    assert.equal(unauthorized.statusCode, 404);
    assert.equal(queries.filter((query) => query.sql.startsWith('DELETE')).length, 1);

    const invalid = await callHandler(deleteExpense, { params: { id: 'not-an-id' } });
    assert.equal(invalid.statusCode, 400);
  } finally {
    mock.restore();
  }
});

test('expense deletion rolls back when deleting the row fails', async () => {
  const mock = mockConnection(async (sql) => {
    if (sql.startsWith('SELECT')) return [[{ id: 31, userId: 17, amount: '25.50' }]];
    throw new Error('simulated delete failure');
  });
  try {
    const result = await callHandler(deleteExpense, {
      params: { id: '31' },
      user: { userId: 17 }
    });
    assert.equal(result.statusCode, 500);
    assert.ok(mock.connection.events.includes('rollback'));
    assert.ok(!mock.connection.events.includes('commit'));
    assert.equal(mock.connection.events.at(-1), 'release');
  } finally {
    mock.restore();
  }
});
