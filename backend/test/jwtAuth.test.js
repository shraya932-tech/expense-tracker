const assert = require('node:assert/strict');
const test = require('node:test');
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET = 'test-secret-with-sufficient-length-for-hmac';
const pool = require('../db');
const { authenticate } = require('../middleware/authMiddleware');

async function callMiddleware(authorization) {
  const request = {
    headers: authorization ? { authorization } : {},
    get(name) {
      return this.headers[name.toLowerCase()];
    }
  };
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

test('missing, malformed, invalid and expired bearer tokens return 401', async () => {
  let queries = 0;
  const restore = mockQueries(async () => {
    queries += 1;
    return [[]];
  });
  try {
    const expiredToken = jwt.sign({ userId: 17 }, process.env.JWT_SECRET, { expiresIn: -1 });
    for (const header of [undefined, 'Basic abc', 'Bearer invalid', `Bearer ${expiredToken}`]) {
      const result = await callMiddleware(header);
      assert.equal(result.statusCode, 401);
      assert.equal(result.body.message, 'Unauthorized');
    }
    assert.equal(queries, 0);
  } finally {
    restore();
  }
});

test('a valid bearer token resolves req.user.userId from the verified claim', async () => {
  let query;
  const restore = mockQueries(async (sql, values) => {
    query = { sql, values };
    return [[{ id: 17, name: 'Test User', email: 'test@example.com', is_premium: 1 }]];
  });
  try {
    const token = jwt.sign({ userId: 17 }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const result = await callMiddleware(`Bearer ${token}`);
    assert.equal(result.nextCalled, true);
    assert.deepEqual(result.user, {
      userId: 17,
      name: 'Test User',
      email: 'test@example.com',
      isPremium: true
    });
    assert.match(query.sql, /WHERE id = \?/);
    assert.deepEqual(query.values, [17]);
  } finally {
    restore();
  }
});
