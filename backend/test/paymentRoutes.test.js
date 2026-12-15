const assert = require('node:assert/strict');
const test = require('node:test');
const { app } = require('../server');

test('payment order endpoints reject requests without a JWT', async () => {
  const server = app.listen(0);
  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;
    for (const [path, method, body] of [
      ['/api/payments/orders', 'POST', {}],
      [`/api/payments/orders/pr_${'a'.repeat(32)}/verify`, 'POST', {}],
      ['/api/premium/leaderboard', 'GET', undefined]
    ]) {
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        ...(body === undefined
          ? {}
          : {
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body)
            })
      });
      assert.equal(response.status, 401);
      assert.deepEqual(await response.json(), { message: 'Unauthorized' });
    }
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});
