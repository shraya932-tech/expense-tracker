const pool = require('../db');

async function getLeaderboard(request, response) {
  try {
    const [users] = await pool.execute(`
      SELECT
        u.id,
        u.name AS userName,
        COALESCE(SUM(e.amount), 0) AS totalExpenses,
        COUNT(e.id) AS expenseCount
      FROM users AS u
      LEFT JOIN expenses AS e ON e.userId = u.id
      GROUP BY u.id, u.name
      ORDER BY totalExpenses DESC, u.id ASC
    `);
    const leaderboard = users.map((user, index) => ({
      rank: index + 1,
      userName: user.userName,
      totalExpenses: user.totalExpenses
    }));

    return response.status(200).json({
      leaderboard,
      hasExpenses: users.some((user) => Number(user.expenseCount) > 0)
    });
  } catch (error) {
    console.error('Fetching expense leaderboard failed:', error.message);
    return response.status(500).json({ message: 'Internal server error' });
  }
}

module.exports = { getLeaderboard };
