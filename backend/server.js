const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const cors = require('cors');
const express = require('express');
const pool = require('./db');
const authRoutes = require('./routes/authRoutes');
const expenseRoutes = require('./routes/expenseRoutes');
const { getSessionUserId } = require('./session');

const app = express();
const port = Number(process.env.PORT) || 5000;
const frontendDirectory = path.resolve(__dirname, '..');
const frontendFiles = new Set(['index.html', 'login.html', 'dashboard.html', 'style.css', 'auth.js', 'script.js']);

app.use(cors());
app.use(express.json({ limit: '10kb' }));
app.use('/api/auth', authRoutes);
app.use('/api/expenses', expenseRoutes);
app.get('/api/health', async (request, response) => {
  try {
    await pool.query('SELECT 1');
    return response.status(200).json({ message: 'API and database are ready' });
  } catch (error) {
    console.error('Database health check failed:', error.message);
    return response.status(500).json({ message: 'Database connection failed' });
  }
});
app.get('/dashboard.html', (request, response, next) => {
  if (!getSessionUserId(request)) {
    return response.redirect('/login.html');
  }
  return response.sendFile(path.join(frontendDirectory, 'dashboard.html'), (error) => {
    if (error) next(error);
  });
});
app.get(['/', '/index.html', '/login.html', '/dashboard.html', '/style.css', '/auth.js', '/script.js'], (request, response, next) => {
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

app.listen(port, () => {
  if (!process.env.SESSION_SECRET) {
    console.warn('SESSION_SECRET is not set; active sessions will be invalidated when the server restarts.');
  }
  console.log(`Expense Tracker is running at http://localhost:${port}`);
});
