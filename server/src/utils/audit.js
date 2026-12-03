const AuditLog = require('../models/AuditLog');

async function audit(req, { action, entityType, entityId, before, after, reason }) {
  try {
    await AuditLog.create({
      actorUserId: req && req.user ? req.user._id : undefined,
      action,
      entityType,
      entityId: entityId ? String(entityId) : undefined,
      before,
      after,
      reason,
      ip: req ? req.ip : undefined,
    });
  } catch (err) {
    console.error('[audit] failed', err.message);
  }
}

module.exports = { audit };
