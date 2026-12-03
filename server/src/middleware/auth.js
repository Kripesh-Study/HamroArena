const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { normalizeRole } = require('../models/User');
const env = require('../config/env');
const { unauthorized, forbidden } = require('../utils/errors');

const COOKIE_NAME = 'hamro_token';

function signToken(user) {
  return jwt.sign({ sub: String(user._id), role: normalizeRole(user.role) }, env.jwtSecret, { expiresIn: env.jwtExpiresIn });
}

function setAuthCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.nodeEnv === 'production',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

function clearAuthCookie(res) {
  res.clearCookie(COOKIE_NAME, { httpOnly: true, sameSite: 'lax', secure: env.nodeEnv === 'production', path: '/' });
}

function tokenFromRequest(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) return authHeader.slice(7);
  if (req.cookies) return req.cookies[COOKIE_NAME] || null;
  return null;
}

async function authenticate(req, res, next) {
  try {
    const token = tokenFromRequest(req);
    if (!token) return next(unauthorized());
    let payload;
    try {
      payload = jwt.verify(token, env.jwtSecret);
    } catch (err) {
      return next(unauthorized('Invalid or expired token'));
    }
    const user = await User.findById(payload.sub);
    if (!user) return next(unauthorized('User not found'));
    if (user.status === 'suspended') return next(forbidden('Account suspended'));
    // Two roles only: legacy roles (customer/staff/competition_manager)
    // act as normal users, never as admins.
    user.role = normalizeRole(user.role);
    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

// Optional auth for public pages that show extra content to signed-in
// users (for example "users" announcements). Never rejects the request.
async function optionalAuthenticate(req, res, next) {
  try {
    const token = tokenFromRequest(req);
    if (token) {
      try {
        const payload = jwt.verify(token, env.jwtSecret);
        const user = await User.findById(payload.sub);
        if (user && user.status !== 'suspended') {
          user.role = normalizeRole(user.role);
          req.user = user;
        }
      } catch (err) {
        // Treat an invalid token as signed out on public routes.
      }
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(normalizeRole(req.user.role))) return next(forbidden('Insufficient permissions'));
    return next();
  };
}

function isAdmin(user) {
  return !!user && normalizeRole(user.role) === 'admin';
}

module.exports = {
  COOKIE_NAME, signToken, setAuthCookie, clearAuthCookie,
  authenticate, optionalAuthenticate, authorize, isAdmin, normalizeRole,
};
