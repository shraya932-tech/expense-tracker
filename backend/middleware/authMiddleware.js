const pool = require('../db');
const jwt = require('jsonwebtoken');

async function authenticate(request, response, next) {
  const authorization = request.get('authorization') || '';
  const match = /^Bearer\s+(\S+)$/i.exec(authorization);
  if (!match) {
    return response.status(401).json({ message: 'Unauthorized' });
  }

  let userId;
  try {
    const payload = jwt.verify(match[1], process.env.JWT_SECRET, { algorithms: ['HS256'] });
    if (!payload || typeof payload !== 'object' || !Number.isSafeInteger(payload.userId) || payload.userId < 1) {
      return response.status(401).json({ message: 'Unauthorized' });
    }
    userId = payload.userId;
  } catch {
    return response.status(401).json({ message: 'Unauthorized' });
  }

  try {
    const [users] = await pool.execute(
      'SELECT id, name, email, is_premium FROM users WHERE id = ? LIMIT 1',
      [userId]
    );
    if (users.length === 0) {
      return response.status(401).json({ message: 'Unauthorized' });
    }
    request.user = {
      userId: Number(users[0].id),
      name: users[0].name,
      email: users[0].email,
      isPremium: Boolean(users[0].is_premium)
    };
    return next();
  } catch (error) {
    console.error('Authentication lookup failed:', error.message);
    return response.status(500).json({ message: 'Internal server error' });
  }
}

function requirePremium(request, response, next) {
  if (!request.user?.isPremium) {
    return response.status(403).json({ message: 'Premium membership is required to view the leaderboard.' });
  }
  return next();
}

module.exports = { authenticate, requirePremium };
