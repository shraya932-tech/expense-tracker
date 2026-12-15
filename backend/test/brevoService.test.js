const assert = require('node:assert/strict');
const test = require('node:test');
const brevoService = require('../services/brevoService');

async function withBrevoEnvironment(callback) {
  const keys = ['BREVO_API_KEY', 'BREVO_SENDER_EMAIL', 'BREVO_SENDER_NAME'];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries({
    BREVO_API_KEY: 'test-api-key',
    BREVO_SENDER_EMAIL: 'verified@example.com',
    BREVO_SENDER_NAME: 'Expense Tracker'
  })) {
    process.env[key] = value;
  }
  try {
    return await callback();
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
}

test('Brevo service sends a transactional HTML and text email and checks provider acceptance', async () => {
  const originalFetch = global.fetch;
  let request;
  global.fetch = async (url, options) => {
    request = { url, options };
    return {
      ok: true,
      async json() {
        return { messageId: 'accepted-message-id' };
      }
    };
  };
  try {
    await withBrevoEnvironment(async () => {
      const result = await brevoService.sendTestEmail('recipient@example.com');
      const body = JSON.parse(request.options.body);
      assert.equal(result.messageId, 'accepted-message-id');
      assert.equal(request.url, 'https://api.brevo.com/v3/smtp/email');
      assert.equal(request.options.headers['api-key'], process.env.BREVO_API_KEY);
      assert.deepEqual(body.to, [{ email: 'recipient@example.com' }]);
      assert.equal(body.sender.email, 'verified@example.com');
      assert.equal(body.subject, 'Expense Tracker - Forgot Password');
      assert.match(body.htmlContent, /Expense Tracker account/);
      assert.match(body.textContent, /Expense Tracker account/);
    });
  } finally {
    global.fetch = originalFetch;
  }
});

test('Brevo service sends a reset link to the provided recipient', async () => {
  const originalFetch = global.fetch;
  let requestBody;
  global.fetch = async (_url, options) => {
    requestBody = JSON.parse(options.body);
    return { ok: true, async json() { return { messageId: 'reset-message-id' }; } };
  };
  try {
    await withBrevoEnvironment(async () => {
      const resetUrl = 'http://localhost:5000/password/resetpassword/018f47a0-7b6c-4c8f-8f20-8dbcf01751b1';
      await brevoService.sendPasswordResetEmail('recipient@example.com', resetUrl);
      assert.deepEqual(requestBody.to, [{ email: 'recipient@example.com' }]);
      assert.match(requestBody.htmlContent, new RegExp(resetUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      assert.match(requestBody.textContent, new RegExp(resetUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      assert.match(requestBody.subject, /Reset your password/);
    });
  } finally {
    global.fetch = originalFetch;
  }
});

test('Brevo service rejects provider auth errors without including credentials', async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => ({ ok: false, status: 401 });
  try {
    await withBrevoEnvironment(async () => {
      await assert.rejects(
        brevoService.sendTestEmail('recipient@example.com'),
        (error) => error.code === 'BREVO_AUTH_FAILED' && !error.message.includes('test-api-key')
      );
    });
  } finally {
    global.fetch = originalFetch;
  }
});

test('Brevo service reports missing settings without making a request', async () => {
  const originalFetch = global.fetch;
  const originalKey = process.env.BREVO_API_KEY;
  const originalSenderEmail = process.env.BREVO_SENDER_EMAIL;
  const originalSenderName = process.env.BREVO_SENDER_NAME;
  delete process.env.BREVO_API_KEY;
  delete process.env.BREVO_SENDER_EMAIL;
  delete process.env.BREVO_SENDER_NAME;
  let fetchCalled = false;
  global.fetch = async () => {
    fetchCalled = true;
    throw new Error('fetch should not be called');
  };
  try {
    assert.throws(brevoService.assertBrevoConfigured, { code: 'BREVO_NOT_CONFIGURED' });
    await assert.rejects(
      brevoService.sendTestEmail('recipient@example.com'),
      { code: 'BREVO_NOT_CONFIGURED' }
    );
    assert.equal(fetchCalled, false);
  } finally {
    global.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = originalKey;
    if (originalSenderEmail === undefined) delete process.env.BREVO_SENDER_EMAIL;
    else process.env.BREVO_SENDER_EMAIL = originalSenderEmail;
    if (originalSenderName === undefined) delete process.env.BREVO_SENDER_NAME;
    else process.env.BREVO_SENDER_NAME = originalSenderName;
  }
});
