const assert = require('node:assert/strict');
const test = require('node:test');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET = 'test-secret-with-sufficient-length-for-hmac';
process.env.JWT_EXPIRES_IN = '1h';
const pool = require('../db');
const { signup, login } = require('../controllers/authController');

async function callHandler(handler, body) {
  const result = { statusCode: 200, body: undefined };
  const response = {
    status(code) {
      result.statusCode = code;
      return this;
    },
    json(payload) {
      result.body = payload;
      return this;
    },
    setHeader(name, value) {
      result[name.toLowerCase()] = value;
      return this;
    }
  };
  await handler({ body }, response);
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
    async beginTransaction() { this.events.push('begin'); },
    async execute(sql, values) {
      this.events.push({ sql, values });
      return implementation(sql, values);
    },
    async commit() { this.events.push('commit'); },
    async rollback() { this.events.push('rollback'); },
    release() { this.events.push('release'); }
  };
  pool.getConnection = async () => connection;
  return {
    connection,
    restore() { pool.getConnection = originalGetConnection; }
  };
}

test('signup validates input and stores only a bcrypt hash', async () => {
  let inserted;
  const restoreQueries = mockQueries(async () => [[]]);
  const transaction = mockConnection(async (sql, values) => {
    inserted = values;
    return [{ insertId: 7 }];
  });
  try {
    const invalid = await callHandler(signup, { name: 'Test User', email: 'not-an-email', password: '12345678' });
    assert.equal(invalid.statusCode, 400);

    const result = await callHandler(signup, { name: ' Test User ', email: 'TEST@example.com', password: '12345678' });
    assert.equal(result.statusCode, 201);
    assert.deepEqual(result.body.user, { id: 7, name: 'Test User', email: 'test@example.com' });
    assert.equal(Object.hasOwn(result.body, 'password'), false);
    assert.equal(inserted[0], 'Test User');
    assert.equal(inserted[1], 'test@example.com');
    assert.notEqual(inserted[2], '12345678');
    assert.match(inserted[2], /^\$2[aby]\$/);
    assert.equal(await bcrypt.compare('12345678', inserted[2]), true);
    assert.deepEqual(transaction.connection.events.map((event) => (
      typeof event === 'string' ? event : 'query'
    )), ['begin', 'query', 'commit', 'release']);
  } finally {
    restoreQueries();
    transaction.restore();
  }
});

test('signup reports an existing email as a conflict', async () => {
  const restore = mockQueries(async () => [[{ id: 1 }]]);
  try {
    const result = await callHandler(signup, { name: 'Test User', email: 'test@example.com', password: '12345678' });
    assert.equal(result.statusCode, 409);
    assert.equal(result.body.message, 'User already exists');
  } finally {
    restore();
  }
});

test('login distinguishes unknown users and incorrect passwords without returning hashes', async () => {
  const passwordHash = await bcrypt.hash('correct-password', 10);
  let userExists = true;
  const restore = mockQueries(async () => [userExists ? [{
    id: 3,
    name: 'Test User',
    email: 'test@example.com',
    password: passwordHash
  }] : []]);
  try {
    const invalid = await callHandler(login, { email: 'bad-email', password: 'correct-password' });
    assert.equal(invalid.statusCode, 400);

    const wrongPassword = await callHandler(login, { email: 'test@example.com', password: 'wrong' });
    assert.equal(wrongPassword.statusCode, 401);
    assert.equal(wrongPassword.body.message, 'User not authorized');

    userExists = false;
    const missingUser = await callHandler(login, { email: 'missing@example.com', password: 'correct-password' });
    assert.equal(missingUser.statusCode, 404);
    assert.equal(missingUser.body.message, 'User not found');

    userExists = true;
    const success = await callHandler(login, { email: 'test@example.com', password: 'correct-password' });
    assert.equal(success.statusCode, 200);
    assert.equal(success.body.message, 'User login successful');
    assert.deepEqual(success.body.user, { id: 3, name: 'Test User', email: 'test@example.com' });
    assert.equal(JSON.stringify(success.body).includes(passwordHash), false);
    const tokenPayload = jwt.verify(success.body.token, process.env.JWT_SECRET);
    assert.equal(tokenPayload.userId, 3);
    assert.ok(tokenPayload.exp - tokenPayload.iat <= 3600);
    assert.equal(success['set-cookie'], undefined);
  } finally {
    restore();
  }
});

test('bcrypt produces distinct hashes for the same password', async () => {
  const firstHash = await bcrypt.hash('same-password', 10);
  const secondHash = await bcrypt.hash('same-password', 10);
  assert.notEqual(firstHash, secondHash);
  assert.equal(await bcrypt.compare('same-password', firstHash), true);
  assert.equal(await bcrypt.compare('same-password', secondHash), true);
});
