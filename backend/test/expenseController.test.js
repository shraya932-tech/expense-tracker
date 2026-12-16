const assert = require('node:assert/strict');
const test = require('node:test');
const pool = require('../db');
const {
  createExpense,
  getExpenses,
  updateExpenseNote,
  getExpenseReport,
  deleteExpense
} = require('../controllers/expenseController');

async function callHandler(handler, { body = {}, params = {}, query = {}, user = { userId: 17 } } = {}) {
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
  await handler({ body, params, query, user }, response);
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
      note: null,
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
    assert.deepEqual(queries[0].values, ['25.50', 'Lunch', null, 'Food', 17]);
    assert.match(queries[0].sql, /VALUES\s*\(\?,\s*\?,\s*\?,\s*\?,\s*\?\)/);
    assert.deepEqual(queries[1].values, [31, 17]);
    assert.deepEqual(mock.connection.events.map((event) => typeof event === 'string' ? event : 'query'), [
      'begin', 'query', 'query', 'commit', 'release'
    ]);
  } finally {
    mock.restore();
  }
});

test('expense creation trims and stores an optional note', async () => {
  const mock = mockConnection(async (sql, values) => {
    if (sql.startsWith('INSERT')) {
      assert.deepEqual(values, ['25.50', 'Lunch', 'Paid with cash', 'Food', 17]);
      return [{ insertId: 32 }];
    }
    return [[{
      id: 32,
      amount: '25.50',
      description: 'Lunch',
      note: 'Paid with cash',
      category: 'Food',
      createdAt: new Date('2026-12-10T08:30:00Z')
    }]];
  });
  try {
    const result = await callHandler(createExpense, {
      body: { amount: '25.50', description: 'Lunch', note: ' Paid with cash ', category: 'Food' }
    });
    assert.equal(result.statusCode, 201);
    assert.equal(result.body.expense.note, 'Paid with cash');
  } finally {
    mock.restore();
  }
});

test('expense pagination counts and fetches only the authenticated user records', async () => {
  const scenarios = [
    { page: '1', limit: '5', count: 4, rowCount: 4, currentPage: 1, totalPages: 1, offset: 0 },
    { page: undefined, limit: undefined, count: 10, rowCount: 10, currentPage: 1, totalPages: 1, offset: 0 },
    { page: '2', limit: '25', count: 51, rowCount: 25, currentPage: 2, totalPages: 3, offset: 25 },
    { page: '2', limit: '50', count: 100, rowCount: 50, currentPage: 2, totalPages: 2, offset: 50 },
    { page: '2', limit: '100', count: 201, rowCount: 100, currentPage: 2, totalPages: 3, offset: 100 },
    { page: '99', limit: '10', count: 25, rowCount: 5, currentPage: 3, totalPages: 3, offset: 20 },
    { page: '1', limit: '5', count: 0, rowCount: 0, currentPage: 1, totalPages: 0, offset: 0 }
  ];

  for (const scenario of scenarios) {
    const queries = [];
    const restore = mockQueries(async (sql, values) => {
      queries.push({ sql, values });
      if (sql.includes('COUNT(*)')) {
        return [[{ totalExpenses: scenario.count, totalAmount: '123.45' }]];
      }
      return [[...Array(scenario.rowCount)].map((_, index) => ({
        id: index + 1,
        amount: '12.00',
        description: 'Bus',
        note: 'Monthly pass',
        category: 'Travel',
        createdAt: new Date()
      }))];
    });
    try {
      const result = await callHandler(getExpenses, {
        query: {
          ...(scenario.page === undefined ? {} : { page: scenario.page }),
          ...(scenario.limit === undefined ? {} : { limit: scenario.limit })
        },
        user: { userId: 22 }
      });
      assert.equal(result.statusCode, 200);
      assert.equal(result.body.expenses.length, scenario.rowCount);
      if (scenario.rowCount > 0) assert.equal(result.body.expenses[0].note, 'Monthly pass');
      assert.equal(result.body.totalAmount, '123.45');
      assert.deepEqual(result.body.pagination, {
        currentPage: scenario.currentPage,
        totalPages: scenario.totalPages,
        totalExpenses: scenario.count,
        limit: scenario.limit === undefined ? 10 : Number(scenario.limit),
        hasNextPage: scenario.currentPage < scenario.totalPages,
        hasPreviousPage: scenario.currentPage > 1,
        nextPage: scenario.currentPage < scenario.totalPages ? scenario.currentPage + 1 : null,
        previousPage: scenario.currentPage > 1 ? scenario.currentPage - 1 : null
      });
      assert.match(queries[0].sql, /COUNT\(\*\).*SUM\(amount\).*WHERE userId = \?/);
      assert.deepEqual(queries[0].values, [22]);
      assert.match(queries[1].sql, /WHERE userId = \?/);
      assert.match(queries[1].sql, /SELECT id, amount, description, note, category, createdAt/);
      assert.match(queries[1].sql, /ORDER BY createdAt DESC, id DESC/);
      assert.match(queries[1].sql, /LIMIT \? OFFSET \?/);
      assert.deepEqual(queries[1].values, [
        22,
        scenario.limit === undefined ? 10 : Number(scenario.limit),
        scenario.offset
      ]);
    } finally {
      restore();
    }
  }
});

test('expense note update is user-scoped, parameterized, and transactional', async () => {
  const queries = [];
  let note = 'Old note';
  let exists = true;
  const mock = mockConnection(async (sql, values) => {
    queries.push({ sql, values });
    if (sql.startsWith('SELECT id FROM expenses')) return [exists ? [{ id: 31 }] : []];
    if (sql.startsWith('UPDATE expenses')) {
      note = values[0];
      return [{ affectedRows: 1 }];
    }
    if (sql.startsWith('SELECT note FROM expenses')) return [[{ note }]];
    return [[]];
  });
  try {
    const updated = await callHandler(updateExpenseNote, {
      params: { id: '31' },
      body: { note: '  Taxi to airport  ' },
      user: { userId: 22 }
    });
    assert.equal(updated.statusCode, 200);
    assert.equal(updated.body.note, 'Taxi to airport');
    assert.deepEqual(queries[0].values, [31, 22]);
    assert.match(queries[0].sql, /WHERE id = \? AND userId = \? FOR UPDATE/);
    assert.deepEqual(queries[1].values, ['Taxi to airport', 31, 22]);
    assert.match(queries[1].sql, /UPDATE expenses SET note = \? WHERE id = \? AND userId = \?/);
    assert.ok(mock.connection.events.includes('commit'));

    queries.length = 0;
    exists = false;
    const anotherUsersExpense = await callHandler(updateExpenseNote, {
      params: { id: '31' },
      body: { note: 'Private note' },
      user: { userId: 99 }
    });
    assert.equal(anotherUsersExpense.statusCode, 404);
    assert.equal(queries.some((query) => query.sql.startsWith('UPDATE')), false);

    const tooLong = await callHandler(updateExpenseNote, {
      params: { id: '31' },
      body: { note: 'x'.repeat(501) }
    });
    assert.equal(tooLong.statusCode, 400);
  } finally {
    mock.restore();
  }
});

test('expense pagination rejects invalid page numbers without querying the database', async () => {
  let queryCount = 0;
  const restore = mockQueries(async () => {
    queryCount += 1;
    return [[]];
  });
  try {
    for (const query of [
      { page: '0' },
      { page: '-1' },
      { page: 'abc' },
      { page: '1.5' },
      { page: '01' },
      { page: '9007199254740992' },
      { limit: '0' },
      { limit: '4' },
      { limit: '6' },
      { limit: '101' },
      { limit: '10.5' },
      { limit: 'abc' },
      { limit: '010' }
    ]) {
      const result = await callHandler(getExpenses, { query });
      assert.equal(result.statusCode, 400);
      assert.match(result.body.message, /positive integer/);
    }
    assert.equal(queryCount, 0);
  } finally {
    restore();
  }
});

test('expense report is date-filtered and scoped to the authenticated user', async () => {
  let query;
  const restore = mockQueries(async (sql, values) => {
    query = { sql, values };
    return [[{
      id: 4,
      amount: '12.00',
      description: 'Bus',
      note: 'Monthly pass',
      category: 'Travel',
      createdAt: new Date()
    }]];
  });
  try {
    const result = await callHandler(getExpenseReport, {
      query: { start: '1798761600', end: '1798848000' },
      user: { userId: 22 }
    });
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.expenses.length, 1);
    assert.equal(result.body.expenses[0].note, 'Monthly pass');
    assert.match(query.sql, /SELECT id, amount, description, note, category, createdAt/);
    assert.match(query.sql, /WHERE userId = \? AND createdAt >= FROM_UNIXTIME\(\?\) AND createdAt < FROM_UNIXTIME\(\?\)/);
    assert.deepEqual(query.values, [22, 1798761600, 1798848000]);

    const invalid = await callHandler(getExpenseReport, {
      query: { start: 'invalid', end: '1798848000' }
    });
    assert.equal(invalid.statusCode, 400);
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
