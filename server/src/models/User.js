const mongoose = require('mongoose');

// HamroArena has exactly two roles: normal users and admins.
const ROLES = ['user', 'admin'];
const LEGACY_ROLES = ['customer', 'staff', 'competition_manager', 'venue_manager', 'support'];

// Old databases may contain legacy roles. They always become normal
// users — never admins — so old accounts keep working safely.
function normalizeRole(role) {
  return role === 'admin' ? 'admin' : 'user';
}

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    phone: { type: String, trim: true, default: '' },
    passwordHash: { type: String, required: true, select: false },
    role: {
      type: String,
      default: 'user',
      index: true,
      validate: {
        validator(v) {
          if (ROLES.includes(v)) return true;
          // Legacy values on existing documents stay loadable/savable;
          // they are normalized to "user" for authorization and on save.
          return !this.isNew && LEGACY_ROLES.includes(v);
        },
        message: 'Role must be user or admin',
      },
    },
    status: { type: String, enum: ['active', 'suspended', 'pending_verification'], default: 'active', index: true },
    preferredSports: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Sport' }],
    preferredArea: { type: String, trim: true, default: '' },
    notificationPreferences: {
      email: { type: Boolean, default: true },
      inApp: { type: Boolean, default: true },
      marketing: { type: Boolean, default: false },
    },
    profileImage: { type: String, default: '' },
    emailVerifiedAt: { type: Date },
    resetTokenHash: { type: String, select: false },
    resetTokenExpiresAt: { type: Date, select: false },
  },
  { timestamps: true }
);

// Persist the two-role world: any legacy role becomes "user" on save.
userSchema.pre('validate', function normalizeLegacyRole(next) {
  if (!ROLES.includes(this.role)) this.role = normalizeRole(this.role);
  next();
});

userSchema.methods.toSafeJSON = function toSafeJSON() {
  const obj = this.toObject();
  obj.role = normalizeRole(obj.role);
  delete obj.passwordHash;
  delete obj.resetTokenHash;
  delete obj.resetTokenExpiresAt;
  return obj;
};

module.exports = mongoose.model('User', userSchema);
module.exports.ROLES = ROLES;
module.exports.LEGACY_ROLES = LEGACY_ROLES;
module.exports.normalizeRole = normalizeRole;
