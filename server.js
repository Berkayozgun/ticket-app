import 'dotenv/config';
import { MongoClient } from 'mongodb';
import { loadConfig } from './src/backend/config.js';
import { createApp } from './src/backend/app.js';
import { ensureUserEmailUniqueIndex } from './src/backend/db.js';

const config = loadConfig();

let db;

async function connectToDatabase() {
  try {
    const client = new MongoClient(config.mongoUri);
    await client.connect();
    console.log('MongoDB connection established successfully');
    db = client.db(config.dbName);
    await ensureUserEmailUniqueIndex(db);
  } catch (error) {
    console.error('MongoDB connection error:', error instanceof Error ? error.message : 'Unknown error');
    process.exit(1);
  }
}

const app = createApp({
  getDb: () => db,
  config,
});

connectToDatabase().then(() => {
  app.listen(config.port, () => {
    console.log(`Server is running on port ${config.port}`);
  });
});
