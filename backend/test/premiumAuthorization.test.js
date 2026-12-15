const assert = require('node:assert/strict');
const test = require('node:test');
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET = 'test-secret-with-sufficient-length-for-hmac';
const pool = require('../db');
const { authenticate, requirePremium } = require('../middleware/authMiddleware');

async function checkPremiumFromDatabase(databasePremium, tokenClaims = {}) {
  const token = jwt.sign({ userId: 17, ...tokenClaims }, process.env.JWT_SECRET);
  const request = {
    get(name) {
      return name.toLowerCase() === 'authorization' ? `Bearer ${token}` : undefined;
    }
  };
  const result = { statusCode: undefined, body: undefined, nextCalled: false };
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
  const originalExecute = pool.execute;
  pool.execute = async (sql, values) => {
    assert.match(sql, /SELECT id, name, email, is_premium FROM users/);
    assert.deepEqual(values, [17]);
    return [[{
      id: 17,
      name: 'Test User',
      email: 'test@example.com',
      is_premium: databasePremium
    }]];
  };
  try {
    await authenticate(request, response, () => {
      result.nextCalled = true;
      requirePremium(request, response, () => {
        result.leaderboardReached = true;
      });
    });
    return result;
  } finally {
    pool.execute = originalExecute;
  }
}

test('premium access is denied based on the database even when JWT claims premium', async () => {
  const result = await checkPremiumFromDatabase(0, { isPremium: true });
  assert.equal(result.statusCode, 403);
  assert.equal(result.body.message, 'Premium membership is required to view the leaderboard.');
  assert.equal(result.leaderboardReached, undefined);
});

test('a database premium member is allowed even without a premium JWT claim', async () => {
  const result = await checkPremiumFromDatabase(1);
  assert.equal(result.nextCalled, true);
  assert.equal(result.leaderboardReached, true);
  assert.equal(result.statusCode, undefined);
});
