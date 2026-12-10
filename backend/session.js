const crypto = require('node:crypto');

const SESSION_COOKIE_NAME = 'expense_tracker_session';
const SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;
const sessionSecret = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const isProduction = process.env.NODE_ENV === 'production';

function sign(value) {
  return crypto.createHmac('sha256', sessionSecret).update(value).digest('base64url');
}

function createSessionToken(userId) {
  const id = Number(userId);
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new TypeError('A valid user id is required to create a session.');
  }
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS;
  const payload = `${id}.${expiresAt}`;
  return `${payload}.${sign(payload)}`;
}

function getSessionUserId(request) {
  const cookies = request.headers.cookie || '';
  const sessionCookie = cookies
    .split(';')
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(`${SESSION_COOKIE_NAME}=`));
  if (!sessionCookie) return null;

  const token = sessionCookie.slice(SESSION_COOKIE_NAME.length + 1);
  const match = /^(\d+)\.(\d+)\.([A-Za-z0-9_-]+)$/.exec(token);
  if (!match) return null;

  const [, userIdText, expiresAtText, signatureText] = match;
  const payload = `${userIdText}.${expiresAtText}`;
  const expectedSignature = Buffer.from(sign(payload));
  const suppliedSignature = Buffer.from(signatureText);
  if (
    expectedSignature.length !== suppliedSignature.length ||
    !crypto.timingSafeEqual(expectedSignature, suppliedSignature)
  ) {
    return null;
  }

  const userId = Number(userIdText);
  const expiresAt = Number(expiresAtText);
  if (!Number.isSafeInteger(userId) || userId < 1 || expiresAt <= Math.floor(Date.now() / 1000)) {
    return null;
  }
  return userId;
}

function setSessionCookie(response, userId) {
  const secure = isProduction ? '; Secure' : '';
  response.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${createSessionToken(userId)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}${secure}`
  );
}

function clearSessionCookie(response) {
  const secure = isProduction ? '; Secure' : '';
  response.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secure}`
  );
}

module.exports = {
  SESSION_COOKIE_NAME,
  createSessionToken,
  getSessionUserId,
  setSessionCookie,
  clearSessionCookie
};
