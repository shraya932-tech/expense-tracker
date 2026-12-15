const assert = require('node:assert/strict');
const test = require('node:test');
const pool = require('../db');
const { getLeaderboard } = require('../controllers/premiumController');

async function callLeaderboard() {
  const result = { statusCode: undefined, body: undefined };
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
  await getLeaderboard({}, response);
  return result;
}

function mockQuery(implementation) {
  const originalExecute = pool.execute;
  pool.execute = implementation;
  return () => { pool.execute = originalExecute; };
}

test('leaderboard uses one sorted LEFT JOIN aggregate and assigns ranks from SQL order', async () => {
  let query;
  const restore = mockQuery(async (sql) => {
    query = sql;
    return [[
      { userName: 'Highest', totalExpenses: '850.25', expenseCount: 3 },
      { userName: 'Tie A', totalExpenses: '122.00', expenseCount: 1 },
      { userName: 'Tie B', totalExpenses: '122.00', expenseCount: 2 },
      { userName: 'No expenses', totalExpenses: '0.00', expenseCount: 0 }
    ]];
  });
  try {
    const result = await callLeaderboard();
    assert.equal(result.statusCode, 200);
    assert.doesNotMatch(query, /SELECT\s+\*/i);
    assert.match(query, /SELECT\s+u\.name AS userName,/);
    assert.match(query, /LEFT JOIN expenses AS e ON e\.userId = u\.id/);
    assert.match(query, /COALESCE\(SUM\(e\.amount\), 0\) AS totalExpenses/);
    assert.match(query, /COUNT\(e\.id\) AS expenseCount/);
    assert.match(query, /GROUP BY u\.id, u\.name/);
    assert.match(query, /ORDER BY totalExpenses DESC, u\.id ASC/);
    assert.deepEqual(result.body.leaderboard, [
      { rank: 1, userName: 'Highest', totalExpenses: '850.25' },
      { rank: 2, userName: 'Tie A', totalExpenses: '122.00' },
      { rank: 3, userName: 'Tie B', totalExpenses: '122.00' },
      { rank: 4, userName: 'No expenses', totalExpenses: '0.00' }
    ]);
    assert.equal(result.body.hasExpenses, true);
  } finally {
    restore();
  }
});

test('leaderboard handles an empty users table', async () => {
  const restore = mockQuery(async () => [[]]);
  try {
    const result = await callLeaderboard();
    assert.equal(result.statusCode, 200);
    assert.deepEqual(result.body, { leaderboard: [], hasExpenses: false });
  } finally {
    restore();
  }
});

test('leaderboard reports when users have no expense records', async () => {
  const restore = mockQuery(async () => [[
    { id: 9, userName: 'No expenses', totalExpenses: '0.00', expenseCount: 0 }
  ]]);
  try {
    const result = await callLeaderboard();
    assert.equal(result.statusCode, 200);
    assert.deepEqual(result.body.leaderboard, [
      { rank: 1, userName: 'No expenses', totalExpenses: '0.00' }
    ]);
    assert.equal(result.body.hasExpenses, false);
  } finally {
    restore();
  }
});
