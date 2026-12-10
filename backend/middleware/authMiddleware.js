const pool = require('../db');
const { getSessionUserId } = require('../session');

async function authenticate(request, response, next) {
  const userId = getSessionUserId(request);
  if (!userId) {
    return response.status(401).json({ message: 'Unauthorized' });
  }

  try {
    const [users] = await pool.execute(
      'SELECT id, name, email FROM users WHERE id = ? LIMIT 1',
      [userId]
    );
    if (users.length === 0) {
      return response.status(401).json({ message: 'Unauthorized' });
    }
    request.user = users[0];
    return next();
  } catch (error) {
    console.error('Authentication lookup failed:', error.message);
    return response.status(500).json({ message: 'Internal server error' });
  }
}

module.exports = { authenticate };
