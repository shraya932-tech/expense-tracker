const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const pool = require('../db');
const { withTransaction } = require('../databaseTransaction');

const saltRounds = 10;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const maxBcryptPasswordBytes = 72;

function isValidEmail(email) {
  return typeof email === 'string' && email.length <= 254 && emailPattern.test(email);
}

function isValidPassword(password) {
  return typeof password === 'string' &&
    password.length >= 8 &&
    Buffer.byteLength(password, 'utf8') <= maxBcryptPasswordBytes;
}

function isLoginPassword(password) {
  return typeof password === 'string' &&
    password.length > 0 &&
    Buffer.byteLength(password, 'utf8') <= maxBcryptPasswordBytes;
}

function sendServerError(response) {
  return response.status(500).json({ message: 'Internal server error' });
}

async function signup(request, response) {
  const { name, email, password } = request.body || {};
  const normalizedName = typeof name === 'string' ? name.trim() : '';
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!normalizedName || normalizedName.length > 100 || !isValidEmail(normalizedEmail) || !isValidPassword(password)) {
    return response.status(400).json({
      message: `Enter a name, a valid email address, and a password of at least 8 characters (up to ${maxBcryptPasswordBytes} UTF-8 bytes).`
    });
  }

  try {
    const [existingUsers] = await pool.execute('SELECT id FROM users WHERE email = ? LIMIT 1', [normalizedEmail]);
    if (existingUsers.length > 0) {
      return response.status(409).json({ message: 'User already exists' });
    }

    const passwordHash = await bcrypt.hash(password, saltRounds);
    const [result] = await withTransaction(pool, (connection) => connection.execute(
      'INSERT INTO users (name, email, password) VALUES (?, ?, ?)',
      [normalizedName, normalizedEmail, passwordHash]
    ));
    return response.status(201).json({
      message: 'User registered successfully',
      user: { id: result.insertId, name: normalizedName, email: normalizedEmail }
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return response.status(409).json({ message: 'User already exists' });
    }
    console.error('Signup failed:', error.message);
    return sendServerError(response);
  }
}

async function login(request, response) {
  const { email, password } = request.body || {};
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!isValidEmail(normalizedEmail) || !isLoginPassword(password)) {
    return response.status(400).json({
      message: `Enter a valid email address and a password of up to ${maxBcryptPasswordBytes} UTF-8 bytes.`
    });
  }

  try {
    const [users] = await pool.execute(
      'SELECT id, name, email, password FROM users WHERE email = ? LIMIT 1',
      [normalizedEmail]
    );
    if (users.length === 0) {
      return response.status(404).json({ message: 'User not found' });
    }

    const user = users[0];
    const isAuthorized = await bcrypt.compare(password, user.password);
    if (!isAuthorized) {
      return response.status(401).json({ message: 'User not authorized' });
    }
    const token = jwt.sign(
      { userId: user.id },
      process.env.JWT_SECRET,
      {
        algorithm: 'HS256',
        expiresIn: process.env.JWT_EXPIRES_IN || '1h'
      }
    );
    return response.status(200).json({
      message: 'User login successful',
      token,
      user: { id: user.id, name: user.name, email: user.email }
    });
  } catch (error) {
    console.error('Login failed:', error.message);
    return sendServerError(response);
  }
}

function currentUser(request, response) {
  return response.status(200).json({
    user: {
      id: request.user.userId,
      name: request.user.name,
      email: request.user.email,
      isPremium: request.user.isPremium
    }
  });
}

function logout(request, response) {
  return response.status(200).json({ message: 'Logged out successfully' });
}

module.exports = { signup, login, currentUser, logout };
