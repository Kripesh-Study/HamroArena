const mongoose = require('mongoose');
const env = require('./env');

let memoryServer = null;

async function connectDB(uri) {
  if (mongoose.connection.readyState === 1) return mongoose.connection;
  let target = uri || env.mongoUri;
  if (!target) {
    if (env.isProduction) {
      throw new Error('[db] MONGODB_URI is required in production; refusing the in-memory dev fallback');
    }
    // Dev/test fallback: in-memory MongoDB so the app runs with no local mongod.
    const { MongoMemoryServer } = require('mongodb-memory-server');
    memoryServer = await MongoMemoryServer.create();
    target = memoryServer.getUri();
    console.log('[db] Using mongodb-memory-server fallback');
  }
  await mongoose.connect(target);
  console.log('[db] MongoDB connected');
  return mongoose.connection;
}

async function disconnectDB() {
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}

module.exports = { connectDB, disconnectDB };
