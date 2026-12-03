const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { z } = require('zod');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const env = require('../config/env');
const { asyncHandler, sendSuccess, ApiError, badRequest, unauthorized, conflict } = require('../utils/errors');
const { validate } = require('../middleware/validate');
const { authenticate, signToken, setAuthCookie, clearAuthCookie } = require('../middleware/auth');
const { sendEmail } = require('../utils/email');
const { hashToken } = require('../utils/codes');

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.nodeEnv === 'test' ? 10000 : 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many attempts, please try again later' } },
});

const registerSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(8).max(200),
  phone: z.string().max(30).optional(),
});
const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });
const forgotSchema = z.object({ email: z.string().email() });
const resetSchema = z.object({ token: z.string().min(10), newPassword: z.string().min(8).max(200) });
const changeSchema = z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(8).max(200) });

router.post('/register', authLimiter, validate({ body: registerSchema }), asyncHandler(async (req, res) => {
  const { name, email, password, phone } = req.body;
  const normalized = email.toLowerCase().trim();
  const existing = await User.findOne({ email: normalized });
  if (existing) throw conflict('Email already registered', 'EMAIL_TAKEN');
  const passwordHash = await bcrypt.hash(password, 10);
  const user = await User.create({ name, email: normalized, phone: phone || '', passwordHash, role: 'user' });
  const token = signToken(user);
  setAuthCookie(res, token);
  return sendSuccess(res, 201, { user: user.toSafeJSON(), token }, 'Registered successfully');
}));

router.post('/login', authLimiter, validate({ body: loginSchema }), asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email: email.toLowerCase().trim() }).select('+passwordHash');
  if (!user) throw unauthorized('Invalid email or password');
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) throw unauthorized('Invalid email or password');
  if (user.status === 'suspended') throw new ApiError(403, 'FORBIDDEN', 'Account suspended');
  const token = signToken(user);
  setAuthCookie(res, token);
  return sendSuccess(res, 200, { user: user.toSafeJSON(), token }, 'Logged in');
}));

router.post('/logout', (req, res) => {
  clearAuthCookie(res);
  return sendSuccess(res, 200, {}, 'Logged out');
});

router.get('/me', authenticate, asyncHandler(async (req, res) => {
  return sendSuccess(res, 200, { user: req.user.toSafeJSON() });
}));

router.post('/forgot-password', authLimiter, validate({ body: forgotSchema }), asyncHandler(async (req, res) => {
  const { email } = req.body;
  const user = await User.findOne({ email: email.toLowerCase().trim() }).select('+resetTokenHash +resetTokenExpiresAt');
  let devResetToken;
  if (user) {
    const rawToken = crypto.randomBytes(32).toString('hex');
    user.resetTokenHash = hashToken(rawToken);
    user.resetTokenExpiresAt = new Date(Date.now() + 60 * 60 * 1000);
    await user.save();
    const link = `${env.clientUrl}/reset-password?token=${rawToken}`;
    await sendEmail({
      to: user.email,
      subject: 'HamroArena password reset',
      body: `Reset your password using this link (valid 1 hour): ${link}\nToken: ${rawToken}`,
    });
    // Testability: expose the raw token only outside production. The email
    // stub log (server/logs/emails.log) always contains the link.
    if (env.nodeEnv !== 'production') devResetToken = rawToken;
  }
  const data = { message: 'If an account exists for this email, a reset link has been sent.' };
  if (devResetToken) data.devResetToken = devResetToken;
  return sendSuccess(res, 200, data, data.message);
}));

router.post('/reset-password', authLimiter, validate({ body: resetSchema }), asyncHandler(async (req, res) => {
  const { token, newPassword } = req.body;
  const user = await User.findOne({
    resetTokenHash: hashToken(token),
    resetTokenExpiresAt: { $gt: new Date() },
  }).select('+passwordHash +resetTokenHash +resetTokenExpiresAt');
  if (!user) throw badRequest('Invalid or expired reset token', 'INVALID_TOKEN');
  user.passwordHash = await bcrypt.hash(newPassword, 10);
  user.resetTokenHash = undefined;
  user.resetTokenExpiresAt = undefined;
  await user.save();
  return sendSuccess(res, 200, {}, 'Password reset successfully');
}));

router.post('/change-password', authenticate, validate({ body: changeSchema }), asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const user = await User.findById(req.user._id).select('+passwordHash');
  const ok = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!ok) throw badRequest('Current password is incorrect', 'WRONG_PASSWORD');
  user.passwordHash = await bcrypt.hash(newPassword, 10);
  await user.save();
  return sendSuccess(res, 200, {}, 'Password changed');
}));

module.exports = router;
