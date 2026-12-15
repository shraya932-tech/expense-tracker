const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const cors = require('cors');
const express = require('express');
const pool = require('./db');
const authRoutes = require('./routes/authRoutes');
const expenseRoutes = require('./routes/expenseRoutes');
const paymentRoutes = require('./routes/paymentRoutes');
const premiumRoutes = require('./routes/premiumRoutes');
const passwordRoutes = require('./routes/passwordRoutes');
const { ensurePaymentSchema } = require('./databaseMigrations');

const app = express();
const port = Number(process.env.PORT) || 5000;
const frontendDirectory = path.resolve(__dirname, '..');
const frontendFiles = new Set(['index.html', 'login.html', 'dashboard.html', 'reset-password.js', 'style.css', 'auth.js', 'script.js']);

if (!process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be set in the project .env file.');
}

app.use(cors());
app.use(express.json({ limit: '10kb' }));
app.use('/api/auth', authRoutes);
app.use('/api/expenses', expenseRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/premium', premiumRoutes);
app.use('/password', passwordRoutes);
app.get('/password/resetpassword/:id', (request, response, next) => {
  response.sendFile(path.join(frontendDirectory, 'reset-password.html'), (error) => {
    if (error) next(error);
  });
});
app.get('/vendor/axios.min.js', (request, response, next) => {
  response.sendFile(path.join(frontendDirectory, 'node_modules', 'axios', 'dist', 'axios.min.js'), (error) => {
    if (error) next(error);
  });
});
app.get('/api/health', async (request, response) => {
  try {
    await pool.query('SELECT 1');
    return response.status(200).json({ message: 'API and database are ready' });
  } catch (error) {
    console.error('Database health check failed:', error.message);
    return response.status(500).json({ message: 'Database connection failed' });
  }
});
app.get(['/', '/index.html', '/login.html', '/dashboard.html', '/reset-password.js', '/style.css', '/auth.js', '/script.js'], (request, response, next) => {
  const fileName = request.path === '/' ? 'index.html' : request.path.slice(1);
  if (!frontendFiles.has(fileName)) {
    return response.sendStatus(404);
  }
  return response.sendFile(path.join(frontendDirectory, fileName), (error) => {
    if (error) next(error);
  });
});
app.use((error, request, response, next) => {
  if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
    return response.status(400).json({ message: 'Request body must be valid JSON' });
  }
  console.error('Request failed:', error.message);
  return response.status(500).json({ message: 'Internal server error' });
});

async function startServer() {
  await ensurePaymentSchema();
  return app.listen(port, () => {
    console.log(`Expense Tracker is running at http://localhost:${port}`);
  });
}

if (require.main === module) {
  startServer().catch((error) => {
    console.error('Application startup failed:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { app, startServer };
