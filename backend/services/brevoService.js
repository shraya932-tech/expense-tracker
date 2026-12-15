const brevoEndpoint = 'https://api.brevo.com/v3/smtp/email';

function getBrevoConfiguration() {
  const apiKey = process.env.BREVO_API_KEY?.trim();
  const senderEmail = process.env.BREVO_SENDER_EMAIL?.trim();
  const senderName = process.env.BREVO_SENDER_NAME?.trim();
  if (!apiKey || !senderEmail || !senderName) {
    const error = new Error('Brevo email settings are not configured.');
    error.code = 'BREVO_NOT_CONFIGURED';
    throw error;
  }
  return { apiKey, senderEmail, senderName };
}

function assertBrevoConfigured() {
  getBrevoConfiguration();
}

async function sendTestEmail(recipientEmail) {
  return sendTransactionalEmail({
    recipientEmail,
    subject: 'Expense Tracker - Forgot Password',
    htmlContent: '<p>Hello,</p><p>We received a request regarding your Expense Tracker account.</p><p>This is a test email sent through our integrated Brevo mailing service. If you did not request it, you can ignore this message.</p><p>Thank you,<br>Expense Tracker Team</p>',
    textContent: 'Hello,\n\nWe received a request regarding your Expense Tracker account.\n\nThis is a test email sent through our integrated Brevo mailing service. If you did not request it, you can ignore this message.\n\nThank you,\nExpense Tracker Team.'
  });
}

async function sendPasswordResetEmail(recipientEmail, resetUrl) {
  return sendTransactionalEmail({
    recipientEmail,
    subject: 'Expense Tracker - Reset your password',
    htmlContent: `<p>Hello,</p><p>We received a request to reset the password for your Expense Tracker account.</p><p><a href="${resetUrl}">Reset your password</a></p><p>This link can be used once and expires in one hour. If you did not request this, you can ignore this message.</p><p>Thank you,<br>Expense Tracker Team</p>`,
    textContent: `Hello,\n\nWe received a request to reset the password for your Expense Tracker account.\n\nOpen this one-time link within one hour:\n${resetUrl}\n\nIf you did not request this, you can ignore this message.\n\nThank you,\nExpense Tracker Team.`
  });
}

async function sendTransactionalEmail({ recipientEmail, subject, htmlContent, textContent }) {
  const { apiKey, senderEmail, senderName } = getBrevoConfiguration();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);
  let response;

  try {
    response = await fetch(brevoEndpoint, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'api-key': apiKey,
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        sender: { email: senderEmail, name: senderName },
        to: [{ email: recipientEmail }],
        subject,
        htmlContent,
        textContent
      }),
      signal: controller.signal
    });
  } catch (cause) {
    const error = new Error(cause.name === 'AbortError'
      ? 'Brevo email request timed out.'
      : 'Brevo email service is unavailable.');
    error.code = cause.name === 'AbortError' ? 'BREVO_TIMEOUT' : 'BREVO_UNAVAILABLE';
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }

  if (!response.ok) {
    const error = new Error('Brevo rejected the email request.');
    error.code = response.status === 401 || response.status === 403
      ? 'BREVO_AUTH_FAILED'
      : response.status === 429
        ? 'BREVO_RATE_LIMIT'
        : 'BREVO_API_FAILURE';
    throw error;
  }

  let result;
  try {
    result = await response.json();
  } catch {
    const error = new Error('Brevo returned an invalid response.');
    error.code = 'BREVO_INVALID_RESPONSE';
    throw error;
  }
  if (typeof result.messageId !== 'string' || !result.messageId) {
    const error = new Error('Brevo did not confirm accepting the email request.');
    error.code = 'BREVO_INVALID_RESPONSE';
    throw error;
  }
  return { messageId: result.messageId };
}

module.exports = { assertBrevoConfigured, sendTestEmail, sendPasswordResetEmail };
