const assert = require('node:assert/strict');
const test = require('node:test');
const bcrypt = require('bcrypt');
const pool = require('../db');
const brevoService = require('../services/brevoService');
const {
  forgotPassword,
  validateResetRequest,
  resetPassword
} = require('../controllers/passwordController');

const resetId = '018f47a0-7b6c-4c8f-8f20-8dbcf01751b1';

async function callHandler(handler, { body = {}, params = {} } = {}) {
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
  await handler({ body, params }, response);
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

function mockBrevo(send = async () => ({ messageId: 'test-id' })) {
  const originalSend = brevoService.sendPasswordResetEmail;
  brevoService.sendPasswordResetEmail = send;
  return () => { brevoService.sendPasswordResetEmail = originalSend; };
}

test('forgot-password endpoint validates email before querying the account', async () => {
  let queries = 0;
  const restoreQueries = mockQueries(async () => {
    queries += 1;
    return [[]];
  });
  const restoreBrevo = mockBrevo();
  try {
    const missing = await callHandler(forgotPassword, { body: {} });
    const invalid = await callHandler(forgotPassword, { body: { email: 'not-an-email' } });
    assert.equal(missing.statusCode, 400);
    assert.equal(invalid.statusCode, 400);
    assert.equal(queries, 0);
  } finally {
    restoreQueries();
    restoreBrevo();
  }
});

test('registered email creates one active UUID request and sends its one-hour reset link', async () => {
  let resetUrl;
  const restoreQueries = mockQueries(async (sql, values) => {
    assert.match(sql, /WHERE email = \? LIMIT 1/);
    assert.deepEqual(values, ['registered@example.com']);
    return [[{ id: 8, email: 'registered@example.com' }]];
  });
  const transaction = mockConnection(async (sql, values) => {
    if (sql.startsWith('UPDATE ForgotPasswordRequests')) return [{ affectedRows: 1 }];
    if (sql.startsWith('INSERT INTO ForgotPasswordRequests')) {
      assert.match(values[0], /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
      assert.equal(values[1], 8);
      return [{ affectedRows: 1 }];
    }
    assert.fail(`Unexpected transaction query: ${sql}`);
  });
  const restoreBrevo = mockBrevo(async (email, url) => {
    assert.equal(email, 'registered@example.com');
    resetUrl = url;
    return { messageId: 'accepted-message-id' };
  });
  try {
    const result = await callHandler(forgotPassword, {
      body: { email: ' Registered@Example.com ' }
    });
    assert.equal(result.statusCode, 202);
    assert.equal(result.body.success, true);
    assert.match(result.body.message, /If an account exists/);
    assert.equal(JSON.stringify(result.body).includes('accepted-message-id'), false);
    assert.match(resetUrl, /^http:\/\/localhost:5000\/password\/resetpassword\/[0-9a-f-]{36}$/i);
    assert.deepEqual(
      transaction.connection.events.map((event) => typeof event === 'string' ? event : 'query'),
      ['begin', 'query', 'query', 'commit', 'release']
    );
  } finally {
    restoreQueries();
    transaction.restore();
    restoreBrevo();
  }
});

test('unknown account receives the generic response and no reset request or email', async () => {
  const restoreQueries = mockQueries(async () => [[]]);
  const transaction = mockConnection(async () => assert.fail('must not create a request'));
  const restoreBrevo = mockBrevo(async () => assert.fail('must not send an email'));
  try {
    const result = await callHandler(forgotPassword, { body: { email: 'unknown@example.com' } });
    assert.equal(result.statusCode, 202);
    assert.match(result.body.message, /If an account exists/);
    assert.deepEqual(transaction.connection.events, []);
  } finally {
    restoreQueries();
    transaction.restore();
    restoreBrevo();
  }
});

test('email failure leaves the reset request committed and returns a generic response', async () => {
  let resetRequestInserted = false;
  const restoreQueries = mockQueries(async () => [[{ id: 8, email: 'registered@example.com' }]]);
  const transaction = mockConnection(async (sql) => {
    if (sql.startsWith('UPDATE ForgotPasswordRequests')) return [{ affectedRows: 1 }];
    if (sql.startsWith('INSERT INTO ForgotPasswordRequests')) {
      resetRequestInserted = true;
      return [{ affectedRows: 1 }];
    }
    assert.fail(`Unexpected transaction query: ${sql}`);
  });
  const restoreBrevo = mockBrevo(async () => {
    const error = new Error('Brevo authentication failure');
    error.code = 'BREVO_AUTH_FAILED';
    throw error;
  });
  try {
    const result = await callHandler(forgotPassword, {
      body: { email: 'registered@example.com' }
    });
    assert.equal(result.statusCode, 202);
    assert.equal(result.body.success, true);
    assert.equal(resetRequestInserted, true);
    assert.ok(transaction.connection.events.includes('commit'));
  } finally {
    restoreQueries();
    transaction.restore();
    restoreBrevo();
  }
});

test('database lookup failures return a generic server error', async () => {
  const restoreQueries = mockQueries(async () => {
    throw new Error('database connection failure');
  });
  try {
    const result = await callHandler(forgotPassword, {
      body: { email: 'registered@example.com' }
    });
    assert.equal(result.statusCode, 500);
    assert.deepEqual(result.body, {
      success: false,
      message: 'The request could not be completed. Please try again later.'
    });
  } finally {
    restoreQueries();
  }
});

test('reset link validation rejects malformed and inactive UUIDs', async () => {
  let query;
  const restoreQueries = mockQueries(async (sql, values) => {
    query = { sql, values };
    return [[]];
  });
  try {
    const invalid = await callHandler(validateResetRequest, { params: { id: 'not-a-uuid' } });
    assert.equal(invalid.statusCode, 400);
    const inactive = await callHandler(validateResetRequest, { params: { id: resetId } });
    assert.equal(inactive.statusCode, 410);
    assert.match(query.sql, /INNER JOIN users AS u/);
    assert.match(query.sql, /r\.isActive = TRUE/);
    assert.match(query.sql, /DATE_SUB\(CURRENT_TIMESTAMP, INTERVAL 1 HOUR\)/);
    assert.deepEqual(query.values, [resetId]);
  } finally {
    restoreQueries();
  }
});

test('password reset hashes and updates password while deactivating the token transactionally', async () => {
  let active = true;
  let passwordHash;
  const transaction = mockConnection(async (sql, values) => {
    if (sql.startsWith('SELECT r.id')) {
      assert.match(sql, /FOR UPDATE/);
      return [active ? [{ id: resetId, userId: 8 }] : []];
    }
    if (sql.startsWith('UPDATE users')) {
      passwordHash = values[0];
      assert.equal(values[1], 8);
      return [{ affectedRows: 1 }];
    }
    if (sql.startsWith('UPDATE ForgotPasswordRequests')) {
      active = false;
      assert.deepEqual(values, [resetId, 8]);
      return [{ affectedRows: 1 }];
    }
    assert.fail(`Unexpected transaction query: ${sql}`);
  });
  try {
    const result = await callHandler(resetPassword, {
      params: { id: resetId },
      body: { password: 'new-secure-password', confirmPassword: 'new-secure-password' }
    });
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.success, true);
    assert.equal(await bcrypt.compare('new-secure-password', passwordHash), true);
    assert.notEqual(passwordHash, 'new-secure-password');
    assert.equal(active, false);
    assert.deepEqual(
      transaction.connection.events.map((event) => typeof event === 'string' ? event : 'query'),
      ['begin', 'query', 'query', 'query', 'commit', 'release']
    );

    const replay = await callHandler(resetPassword, {
      params: { id: resetId },
      body: { password: 'another-secure-password', confirmPassword: 'another-secure-password' }
    });
    assert.equal(replay.statusCode, 410);
    assert.equal(transaction.connection.events.filter((event) =>
      typeof event === 'object' && event.sql.startsWith('UPDATE users')
    ).length, 1);
  } finally {
    transaction.restore();
  }
});

test('password reset rolls back when request deactivation fails', async () => {
  const transaction = mockConnection(async (sql) => {
    if (sql.startsWith('SELECT r.id')) return [[{ id: resetId, userId: 8 }]];
    if (sql.startsWith('UPDATE users')) return [{ affectedRows: 1 }];
    if (sql.startsWith('UPDATE ForgotPasswordRequests')) throw new Error('deactivation failure');
    assert.fail(`Unexpected transaction query: ${sql}`);
  });
  try {
    const result = await callHandler(resetPassword, {
      params: { id: resetId },
      body: { password: 'new-secure-password', confirmPassword: 'new-secure-password' }
    });
    assert.equal(result.statusCode, 500);
    assert.ok(transaction.connection.events.includes('rollback'));
    assert.ok(!transaction.connection.events.includes('commit'));
  } finally {
    transaction.restore();
  }
});

test('reset password rejects mismatched and weak passwords before database access', async () => {
  let transactions = 0;
  const originalGetConnection = pool.getConnection;
  pool.getConnection = async () => {
    transactions += 1;
    throw new Error('unexpected transaction');
  };
  try {
    const mismatch = await callHandler(resetPassword, {
      params: { id: resetId },
      body: { password: 'new-secure-password', confirmPassword: 'different-password' }
    });
    const weak = await callHandler(resetPassword, {
      params: { id: resetId },
      body: { password: 'short', confirmPassword: 'short' }
    });
    assert.equal(mismatch.statusCode, 400);
    assert.equal(weak.statusCode, 400);
    assert.equal(transactions, 0);
  } finally {
    pool.getConnection = originalGetConnection;
  }
});
