const pool = require('../db');
const bcrypt = require('bcrypt');
const { validate: isUuid, version: uuidVersion, v4: uuidv4 } = require('uuid');
const { withTransaction } = require('../databaseTransaction');
const brevoService = require('../services/brevoService');

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const resetLinkLifetimeHours = 1;
const minimumPasswordLength = 8;
const maximumPasswordBytes = 72;
const genericResponse = {
  success: true,
  message: 'If an account exists for this email, a password reset link will be sent.'
};

function isValidResetId(id) {
  return typeof id === 'string' && isUuid(id) && uuidVersion(id) === 4;
}

function isValidNewPassword(password) {
  return typeof password === 'string' &&
    password.length >= minimumPasswordLength &&
    Buffer.byteLength(password, 'utf8') <= maximumPasswordBytes;
}

function getResetUrl(id) {
  const baseUrl = (process.env.APP_BASE_URL ||
    `http://localhost:${Number(process.env.PORT) || 5000}`).replace(/\/+$/, '');
  return `${baseUrl}/password/resetpassword/${id}`;
}

async function forgotPassword(request, response) {
  const email = typeof request.body?.email === 'string'
    ? request.body.email.trim().toLowerCase()
    : '';
  if (!email) {
    return response.status(400).json({ success: false, message: 'Email address is required.' });
  }
  if (email.length > 254 || !emailPattern.test(email)) {
    return response.status(400).json({ success: false, message: 'Enter a valid email address.' });
  }

  try {
    const [users] = await pool.execute(
      'SELECT id, email FROM users WHERE email = ? LIMIT 1',
      [email]
    );
    if (users.length === 0) {
      return response.status(202).json(genericResponse);
    }

    const resetId = uuidv4();
    await withTransaction(pool, async (connection) => {
      await connection.execute(
        'UPDATE ForgotPasswordRequests SET isActive = FALSE WHERE userId = ? AND isActive = TRUE',
        [users[0].id]
      );
      await connection.execute(
        'INSERT INTO ForgotPasswordRequests (id, userId, isActive) VALUES (?, ?, TRUE)',
        [resetId, users[0].id]
      );
    });

    const resetUrl = getResetUrl(resetId);
    try {
      await brevoService.sendPasswordResetEmail(users[0].email, resetUrl);
    } catch (error) {
      console.error(
        'Password reset email delivery failed:',
        typeof error.code === 'string' ? error.code : 'BREVO_ERROR'
      );
      if (process.env.NODE_ENV === 'development') {
        console.warn('Password reset URL (development only):', resetUrl);
      }
    }
    return response.status(202).json(genericResponse);
  } catch (error) {
    console.error('Forgot-password account lookup failed:', error.message);
    return response.status(500).json({
      success: false,
      message: 'The request could not be completed. Please try again later.'
    });
  }
}

async function validateResetRequest(request, response) {
  const { id } = request.params;
  if (!isValidResetId(id)) {
    return response.status(400).json({ success: false, message: 'This password reset link is invalid.' });
  }

  try {
    const [requests] = await pool.execute(
      `SELECT r.id
       FROM ForgotPasswordRequests AS r
       INNER JOIN users AS u ON u.id = r.userId
       WHERE r.id = ? AND r.isActive = TRUE
         AND r.createdAt >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ${resetLinkLifetimeHours} HOUR)
       LIMIT 1`,
      [id]
    );
    if (requests.length === 0) {
      return response.status(410).json({
        success: false,
        message: 'This password reset link is invalid, expired, or has already been used.'
      });
    }
    return response.status(200).json({ success: true, message: 'Reset link is valid.' });
  } catch (error) {
    console.error('Password reset link validation failed:', error.message);
    return response.status(500).json({
      success: false,
      message: 'The reset link could not be verified. Please try again later.'
    });
  }
}

async function resetPassword(request, response) {
  const { id } = request.params;
  const { password, confirmPassword } = request.body || {};
  if (!isValidResetId(id)) {
    return response.status(400).json({ success: false, message: 'This password reset link is invalid.' });
  }
  if (typeof password !== 'string' || password !== confirmPassword) {
    return response.status(400).json({ success: false, message: 'The password fields must match.' });
  }
  if (!isValidNewPassword(password)) {
    return response.status(400).json({
      success: false,
      message: `Password must be at least ${minimumPasswordLength} characters and no more than ${maximumPasswordBytes} UTF-8 bytes.`
    });
  }

  try {
    const result = await withTransaction(pool, async (connection) => {
      const [requests] = await connection.execute(
        `SELECT r.id, r.userId
         FROM ForgotPasswordRequests AS r
         INNER JOIN users AS u ON u.id = r.userId
         WHERE r.id = ? AND r.isActive = TRUE
           AND r.createdAt >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ${resetLinkLifetimeHours} HOUR)
         LIMIT 1 FOR UPDATE`,
        [id]
      );
      if (requests.length === 0) {
        return { statusCode: 410, message: 'This password reset link is invalid, expired, or has already been used.' };
      }

      const resetRequest = requests[0];
      const passwordHash = await bcrypt.hash(password, 10);
      const [userUpdate] = await connection.execute(
        'UPDATE users SET password = ? WHERE id = ?',
        [passwordHash, resetRequest.userId]
      );
      if (userUpdate.affectedRows !== 1) {
        throw new Error('Password reset user update did not affect exactly one account.');
      }

      const [requestUpdate] = await connection.execute(
        'UPDATE ForgotPasswordRequests SET isActive = FALSE WHERE id = ? AND userId = ? AND isActive = TRUE',
        [id, resetRequest.userId]
      );
      if (requestUpdate.affectedRows !== 1) {
        throw new Error('Password reset request could not be deactivated.');
      }
      return { statusCode: 200, message: 'Password has been reset successfully. You can now log in.' };
    });

    if (result.statusCode !== 200) {
      return response.status(result.statusCode).json({ success: false, message: result.message });
    }
    return response.status(200).json({ success: true, message: result.message });
  } catch (error) {
    console.error('Password reset failed:', error.message);
    return response.status(500).json({
      success: false,
      message: 'The password could not be reset. Please try again later.'
    });
  }
}

module.exports = { forgotPassword, validateResetRequest, resetPassword };
