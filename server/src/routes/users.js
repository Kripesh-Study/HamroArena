const express = require('express');
const { z } = require('zod');
const { asyncHandler, sendSuccess } = require('../utils/errors');
const { validate } = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

const objectId = z.string().regex(/^[a-f0-9]{24}$/i);
const profileSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  phone: z.string().max(30).optional(),
  preferredArea: z.string().max(120).optional(),
  profileImage: z.string().max(500).optional(),
  preferredSports: z.array(objectId).max(20).optional(),
}).refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });

const preferencesSchema = z.object({
  preferredSports: z.array(objectId).max(20).optional(),
  preferredArea: z.string().max(120).optional(),
  notificationPreferences: z.object({
    email: z.boolean().optional(),
    inApp: z.boolean().optional(),
    marketing: z.boolean().optional(),
  }).optional(),
}).refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });

router.get('/me', authenticate, asyncHandler(async (req, res) => {
  return sendSuccess(res, 200, { user: req.user.toSafeJSON() });
}));

router.patch('/me', authenticate, validate({ body: profileSchema }), asyncHandler(async (req, res) => {
  Object.assign(req.user, req.body);
  await req.user.save();
  return sendSuccess(res, 200, { user: req.user.toSafeJSON() }, 'Profile updated');
}));

router.patch('/me/preferences', authenticate, validate({ body: preferencesSchema }), asyncHandler(async (req, res) => {
  const { preferredSports, preferredArea, notificationPreferences } = req.body;
  if (preferredSports) req.user.preferredSports = preferredSports;
  if (preferredArea !== undefined) req.user.preferredArea = preferredArea;
  if (notificationPreferences) {
    req.user.notificationPreferences = { ...req.user.notificationPreferences.toObject(), ...notificationPreferences };
  }
  await req.user.save();
  return sendSuccess(res, 200, { user: req.user.toSafeJSON() }, 'Preferences updated');
}));

module.exports = router;
