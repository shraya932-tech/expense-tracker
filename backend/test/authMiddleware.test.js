const assert = require('node:assert/strict');
const test = require('node:test');
const pool = require('../db');
const { authenticate } = require('../middleware/authMiddleware');
const { createSessionToken, SESSION_COOKIE_NAME } = require('../session');

async function callMiddleware(request) {
  const result = { statusCode: undefined, body: undefined, user: undefined, nextCalled: false };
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
  await authenticate(request, response, () => {
    result.nextCalled = true;
    result.user = request.user;
  });
  return result;
}

function mockQueries(implementation) {
  const originalExecute = pool.execute;
  pool.execute = implementation;
  return () => { pool.execute = originalExecute; };
}

test('unauthenticated requests are rejected before database access', async () => {
  let queryCount = 0;
  const restore = mockQueries(async () => {
    queryCount += 1;
    return [[]];
  });
  try {
    const result = await callMiddleware({ headers: {} });
    assert.equal(result.statusCode, 401);
    assert.equal(result.body.message, 'Unauthorized');
    assert.equal(queryCount, 0);
  } finally {
    restore();
  }
});

test('valid signed sessions resolve a user from the database', async () => {
  let query;
  const restore = mockQueries(async (sql, values) => {
    query = { sql, values };
    return [[{ id: 17, name: 'Test User', email: 'test@example.com' }]];
  });
  try {
    const result = await callMiddleware({
      headers: { cookie: `${SESSION_COOKIE_NAME}=${createSessionToken(17)}` }
    });
    assert.equal(result.nextCalled, true);
    assert.deepEqual(result.user, { id: 17, name: 'Test User', email: 'test@example.com' });
    assert.match(query.sql, /WHERE id = \?/);
    assert.deepEqual(query.values, [17]);
  } finally {
    restore();
  }
});
