const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { db } = require('./db');

const JWT_SECRET = process.env.JWT_SECRET || 'krikbuzz-live-dev-secret-change-me';

function publicUser(row) {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    createdAt: row.created_at,
  };
}

function signToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email, name: user.name, role: user.role },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

function signup({ email, password, name }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(name || '').trim();
  const cleanPassword = String(password || '');

  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { error: 'Valid email is required', status: 400 };
  }
  if (!cleanPassword || cleanPassword.length < 6) {
    return { error: 'Password must be at least 6 characters', status: 400 };
  }
  if (!cleanName || cleanName.length < 2) {
    return { error: 'Name must be at least 2 characters', status: 400 };
  }

  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
  if (exists) {
    return { error: 'An account with this email already exists', status: 409 };
  }

  const id = `user-${crypto.randomUUID()}`;
  const hash = bcrypt.hashSync(cleanPassword, 10);
  const now = new Date().toISOString();

  // Public signup ALWAYS assigns 'fan' role (server-enforced M1)
  db.prepare(
    'INSERT INTO users (id, email, password_hash, name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, cleanEmail, hash, cleanName, 'fan', now);

  const user = publicUser({ id, email: cleanEmail, name: cleanName, role: 'fan', created_at: now });
  const token = signToken(user);
  return { token, user, status: 201 };
}

function login({ email, password }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPassword = String(password || '');

  if (!cleanEmail || !cleanPassword) {
    return { error: 'Email and password are required', status: 400 };
  }

  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);
  if (!row || !bcrypt.compareSync(cleanPassword, row.password_hash)) {
    return { error: 'Invalid email or password', status: 401 };
  }

  const user = publicUser(row);
  const token = signToken(user);
  return { token, user, status: 200 };
}

function parseBearer(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  if (!token) return null;
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch {
    return null;
  }
}

function requireAuth(req, res, next) {
  const payload = parseBearer(req);
  if (!payload) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const userRow = db.prepare('SELECT id, email, name, role, created_at FROM users WHERE id = ?').get(payload.sub);
  if (!userRow) {
    return res.status(401).json({ error: 'Invalid session' });
  }
  req.user = publicUser(userRow);
  next();
}

function optionalAuth(req, _res, next) {
  const payload = parseBearer(req);
  if (payload) {
    const userRow = db.prepare('SELECT id, email, name, role, created_at FROM users WHERE id = ?').get(payload.sub);
    if (userRow) req.user = publicUser(userRow);
  }
  next();
}

function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Admin role required' });
    }
    next();
  });
}

module.exports = {
  signup,
  login,
  requireAuth,
  optionalAuth,
  requireAdmin,
  JWT_SECRET,
};
