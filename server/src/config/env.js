require('dotenv').config();

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';

const DEV_JWT_SECRET = 'dev-only-insecure-secret-change-me';

const env = {
  nodeEnv,
  isProduction,
  port: Number(process.env.PORT || 5000),
  mongoUri: process.env.MONGODB_URI || '',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  apiPublicUrl: process.env.API_PUBLIC_URL || '',
  jwtSecret: process.env.JWT_SECRET || DEV_JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  seedOnBoot: process.env.SEED_ON_BOOT === 'true',
  allowMockPayments: process.env.ALLOW_MOCK_PAYMENTS === 'true',
  timezone: 'Asia/Kathmandu',
  currency: 'NPR',
};

// Fail fast in production instead of silently running insecure:
// a known JWT secret lets anyone forge admin tokens, an empty
// MONGODB_URI would fall back to a throwaway in-memory database,
// and SEED_ON_BOOT would recreate demo accounts with public passwords.
if (isProduction) {
  const problems = [];
  if (!process.env.JWT_SECRET || env.jwtSecret === DEV_JWT_SECRET || env.jwtSecret.length < 32) {
    problems.push('JWT_SECRET must be set to a random secret of at least 32 characters');
  }
  if (!env.mongoUri) {
    problems.push('MONGODB_URI must be set (the in-memory dev database is not allowed in production)');
  }
  if (env.seedOnBoot) {
    problems.push('SEED_ON_BOOT must be false in production (it recreates demo accounts with known passwords)');
  }
  if (env.allowMockPayments) {
    problems.push('ALLOW_MOCK_PAYMENTS must be false in production');
  }
  if (problems.length) {
    throw new Error(`[env] Refusing to start in production:\n- ${problems.join('\n- ')}`);
  }
}

module.exports = env;
