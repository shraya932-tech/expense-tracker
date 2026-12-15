const assert = require('node:assert/strict');
const test = require('node:test');
const pool = require('../db');
const cashfreeClient = require('../cashfreeClient');
const {
  createPremiumOrder,
  verifyPremiumOrder,
  getConfiguredAmount
} = require('../controllers/paymentController');

process.env.CASHFREE_APP_ID ||= 'sandbox-app-for-tests';
process.env.CASHFREE_SECRET_KEY ||= 'sandbox-secret-for-tests';

const user = {
  userId: 17,
  name: 'Test User',
  email: 'test@example.com',
  isPremium: false
};
const orderId = `pr_${'a'.repeat(32)}`;

async function callHandler(handler, { body = {}, params = {}, currentUser = user } = {}) {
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
  await handler({ body, params, user: currentUser }, response);
  return result;
}

function mockExecute(implementation) {
  const originalExecute = pool.execute;
  pool.execute = implementation;
  return () => { pool.execute = originalExecute; };
}

function mockCashfree(client) {
  const originalGetClient = cashfreeClient.getCashfreeClient;
  cashfreeClient.getCashfreeClient = () => client;
  return () => { cashfreeClient.getCashfreeClient = originalGetClient; };
}

function mockConnection(execute) {
  const calls = [];
  const connection = {
    async beginTransaction() { calls.push(['begin']); },
    async execute(sql, values) {
      calls.push([sql, values]);
      return execute(sql, values);
    },
    async commit() { calls.push(['commit']); },
    async rollback() { calls.push(['rollback']); },
    release() { calls.push(['release']); }
  };
  const originalGetConnection = pool.getConnection;
  pool.getConnection = async () => connection;
  return {
    calls,
    restore() { pool.getConnection = originalGetConnection; }
  };
}

test('premium amount must be configured by the backend and cannot come from the request', async () => {
  const originalAmount = process.env.PREMIUM_AMOUNT;
  delete process.env.PREMIUM_AMOUNT;
  try {
    assert.equal(getConfiguredAmount(), null);
    process.env.PREMIUM_AMOUNT = 'not-a-price';
    assert.equal(getConfiguredAmount(), null);
    process.env.PREMIUM_AMOUNT = '249.5';
    assert.equal(getConfiguredAmount(), '249.50');
  } finally {
    if (originalAmount === undefined) delete process.env.PREMIUM_AMOUNT;
    else process.env.PREMIUM_AMOUNT = originalAmount;
  }
});

test('order creation uses server configuration and records a pending order before checkout', async () => {
  const originalEnv = {
    amount: process.env.PREMIUM_AMOUNT,
    appId: process.env.CASHFREE_APP_ID,
    secret: process.env.CASHFREE_SECRET_KEY
  };
  process.env.PREMIUM_AMOUNT = '249.50';
  process.env.CASHFREE_APP_ID = 'sandbox-app';
  process.env.CASHFREE_SECRET_KEY = 'sandbox-secret';
  const queries = [];
  const transaction = mockConnection(async (sql, values) => {
    queries.push({ sql, values });
    return [{ affectedRows: 1 }];
  });
  let gatewayRequest;
  const restoreCashfree = mockCashfree({
    async PGCreateOrder(request) {
      gatewayRequest = request;
      return { data: { payment_session_id: 'session_test_123' } };
    }
  });
  try {
    const result = await callHandler(createPremiumOrder, {
      body: { amount: 0.01, userId: 999 }
    });
    assert.equal(result.statusCode, 201);
    assert.equal(result.body.amount, '249.50');
    assert.equal(result.body.currency, 'INR');
    assert.equal(result.body.environment, 'sandbox');
    assert.match(result.body.orderId, /^pr_[a-f0-9]{32}$/);
    assert.equal(result.body.paymentSessionId, 'session_test_123');
    assert.deepEqual(queries[0].values, [result.body.orderId, user.userId, '249.50', 'PENDING']);
    assert.deepEqual(queries[1].values, ['session_test_123', result.body.orderId, user.userId]);
    assert.deepEqual(transaction.calls.filter(([event]) => event === 'begin' || event === 'commit').map(([event]) => event), [
      'begin', 'commit', 'begin', 'commit'
    ]);
    assert.equal(gatewayRequest.order_amount, 249.5);
    assert.equal(gatewayRequest.order_currency, 'INR');
    assert.equal(gatewayRequest.order_id, result.body.orderId);
    assert.equal(gatewayRequest.customer_details.customer_email, user.email);
    assert.match(gatewayRequest.order_meta.return_url, /cashfree_return=1/);
    assert.equal(JSON.stringify(gatewayRequest).includes('sandbox-secret'), false);
  } finally {
    transaction.restore();
    restoreCashfree();
    if (originalEnv.amount === undefined) delete process.env.PREMIUM_AMOUNT;
    else process.env.PREMIUM_AMOUNT = originalEnv.amount;
    if (originalEnv.appId === undefined) delete process.env.CASHFREE_APP_ID;
    else process.env.CASHFREE_APP_ID = originalEnv.appId;
    if (originalEnv.secret === undefined) delete process.env.CASHFREE_SECRET_KEY;
    else process.env.CASHFREE_SECRET_KEY = originalEnv.secret;
  }
});

test('payment verification scopes order ownership and rejects another user', async () => {
  let gatewayCalls = 0;
  const restoreQueries = mockExecute(async (sql) => {
    assert.match(sql, /WHERE order_id = \? AND user_id = \?/);
    return [[]];
  });
  const restoreCashfree = mockCashfree({
    async PGOrderFetchPayments() {
      gatewayCalls += 1;
      return { data: [] };
    }
  });
  try {
    const result = await callHandler(verifyPremiumOrder, { params: { orderId } });
    assert.equal(result.statusCode, 404);
    assert.equal(gatewayCalls, 0);
  } finally {
    restoreQueries();
    restoreCashfree();
  }
});

test('a provider-confirmed success activates membership once and fetches payments with one argument', async () => {
  let query;
  let userUpdates = 0;
  const transaction = mockConnection(async (sql) => {
    if (sql.startsWith('SELECT status')) return [[{ status: 'PENDING' }]];
    if (sql.startsWith('UPDATE users')) userUpdates += 1;
    return [{ affectedRows: 1 }];
  });
  const restoreQueries = mockExecute(async (sql, values) => {
    query = { sql, values };
    return [[{ order_id: orderId, amount: '249.50', status: 'PENDING' }]];
  });
  let paymentFetchArgs;
  const restoreCashfree = mockCashfree({
    async PGOrderFetchPayments(...args) {
      paymentFetchArgs = args;
      return {
        data: [{
          order_id: orderId,
          payment_status: 'SUCCESS',
          payment_amount: 249.5,
          payment_currency: 'INR',
          cf_payment_id: 4545
        }]
      };
    }
  });
  try {
    const result = await callHandler(verifyPremiumOrder, { params: { orderId } });
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.status, 'SUCCESSFUL');
    assert.equal(result.body.isPremium, true);
    assert.equal(result.body.message, 'Transaction Successful! Welcome to Premium Membership.');
    assert.deepEqual(query.values, [orderId, user.userId]);
    assert.deepEqual(paymentFetchArgs, [orderId]);
    assert.equal(userUpdates, 1);
    assert.ok(transaction.calls.some(([sql]) => typeof sql === 'string' && sql.startsWith('UPDATE orders')));
    assert.ok(transaction.calls.some(([sql]) => typeof sql === 'string' && sql.startsWith('UPDATE users')));
  } finally {
    transaction.restore();
    restoreQueries();
    restoreCashfree();
  }
});

test('a failed or cancelled payment is recorded without activating membership', async () => {
  const transaction = mockConnection(async (sql) => {
    if (sql.startsWith('SELECT status')) return [[{ status: 'PENDING' }]];
    return [{ affectedRows: 1 }];
  });
  const restoreQueries = mockExecute(async () => [[{
    order_id: orderId,
    amount: '249.50',
    status: 'PENDING'
  }]]);
  const restoreCashfree = mockCashfree({
    async PGOrderFetchPayments() {
      return {
        data: [{
          order_id: orderId,
          payment_status: 'FAILED',
          payment_amount: 249.5,
          payment_currency: 'INR',
          cf_payment_id: 4546
        }]
      };
    }
  });
  try {
    const result = await callHandler(verifyPremiumOrder, { params: { orderId } });
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.status, 'FAILED');
    assert.equal(result.body.isPremium, false);
    assert.equal(result.body.message, 'TRANSACTION FAILED.');
    assert.ok(transaction.calls.some(([sql]) => typeof sql === 'string' && sql.startsWith('UPDATE orders')));
    assert.equal(transaction.calls.some(([sql]) => typeof sql === 'string' && sql.startsWith('UPDATE users')), false);
  } finally {
    transaction.restore();
    restoreQueries();
    restoreCashfree();
  }
});

test('a checkout cancellation without a Cashfree payment attempt marks only the order failed', async () => {
  const transaction = mockConnection(async (sql) => {
    if (sql.startsWith('SELECT status')) return [[{ status: 'PENDING' }]];
    return [{ affectedRows: 1 }];
  });
  const restoreQueries = mockExecute(async () => [[{
    order_id: orderId,
    amount: '249.50',
    status: 'PENDING'
  }]]);
  const restoreCashfree = mockCashfree({
    async PGOrderFetchPayments(...args) {
      assert.deepEqual(args, [orderId]);
      return { data: [] };
    }
  });
  try {
    const result = await callHandler(verifyPremiumOrder, {
      params: { orderId },
      body: { cancelled: true }
    });
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.status, 'FAILED');
    assert.equal(result.body.message, 'TRANSACTION FAILED.');
    assert.equal(result.body.isPremium, false);
    assert.equal(transaction.calls.some(([sql]) => typeof sql === 'string' && sql.startsWith('UPDATE users')), false);
  } finally {
    transaction.restore();
    restoreQueries();
    restoreCashfree();
  }
});

test('a provider success with an amount mismatch cannot activate membership', async () => {
  const restoreQueries = mockExecute(async () => [[{
    order_id: orderId,
    amount: '249.50',
    status: 'PENDING'
  }]]);
  const restoreCashfree = mockCashfree({
    async PGOrderFetchPayments() {
      return {
        data: [{
          order_id: orderId,
          payment_status: 'SUCCESS',
          payment_amount: 1,
          payment_currency: 'INR',
          cf_payment_id: 4547
        }]
      };
    }
  });
  try {
    const result = await callHandler(verifyPremiumOrder, { params: { orderId } });
    assert.equal(result.statusCode, 409);
    assert.equal(result.body.message, 'Payment details do not match this order.');
  } finally {
    restoreQueries();
    restoreCashfree();
  }
});

test('a duplicate successful verification does not repeat membership updates', async () => {
  const restoreQueries = mockExecute(async () => [[{
    order_id: orderId,
    amount: '249.50',
    status: 'SUCCESSFUL'
  }]]);
  let gatewayCalls = 0;
  const restoreCashfree = mockCashfree({
    async PGOrderFetchPayments() {
      gatewayCalls += 1;
      return { data: [] };
    }
  });
  try {
    const result = await callHandler(verifyPremiumOrder, { params: { orderId } });
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.status, 'SUCCESSFUL');
    assert.equal(result.body.isPremium, true);
    assert.equal(gatewayCalls, 0);
  } finally {
    restoreQueries();
    restoreCashfree();
  }
});

test('pending payment results cannot update the order or user membership', async () => {
  const restoreQueries = mockExecute(async () => [[{
    order_id: orderId,
    amount: '249.50',
    status: 'PENDING'
  }]]);
  const restoreCashfree = mockCashfree({
    async PGOrderFetchPayments() {
      return {
        data: [{
          order_id: orderId,
          payment_status: 'PENDING',
          payment_amount: 249.5,
          payment_currency: 'INR'
        }]
      };
    }
  });
  try {
    const result = await callHandler(verifyPremiumOrder, { params: { orderId } });
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.status, 'PENDING');
    assert.equal(result.body.isPremium, false);
  } finally {
    restoreQueries();
    restoreCashfree();
  }
});
