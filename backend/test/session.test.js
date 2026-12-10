const assert = require('node:assert/strict');
const test = require('node:test');
const { createSessionToken, getSessionUserId, SESSION_COOKIE_NAME } = require('../session');

test('session tokens identify the signed-in user and reject tampering', () => {
  const token = createSessionToken(42);
  const request = { headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` } };
  assert.equal(getSessionUserId(request), 42);

  request.headers.cookie = `${SESSION_COOKIE_NAME}=${token.slice(0, -1)}x`;
  assert.equal(getSessionUserId(request), null);
});

test('missing and malformed session cookies are unauthenticated', () => {
  assert.equal(getSessionUserId({ headers: {} }), null);
  assert.equal(getSessionUserId({ headers: { cookie: `${SESSION_COOKIE_NAME}=invalid` } }), null);
});
