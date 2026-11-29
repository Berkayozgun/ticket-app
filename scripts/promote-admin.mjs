import 'dotenv/config';
import { MongoClient } from 'mongodb';

const email = process.argv[2]?.trim().toLowerCase();
if (!email) {
  console.error('Usage: node scripts/promote-admin.mjs <user-email>');
  process.exit(1);
}

const mongoUri = process.env.MONGO_URI?.trim() || 'mongodb://localhost:27017';
const dbName = process.env.DB_NAME?.trim() || 'ticket_app';

const client = new MongoClient(mongoUri);
try {
  await client.connect();
  const db = client.db(dbName);
  const result = await db.collection('users').updateOne(
    { email },
    { $set: { role: 'admin' } }
  );

  if (result.matchedCount === 0) {
    console.error('User not found.');
    process.exitCode = 1;
  } else {
    console.log('User role updated to admin.');
  }
} finally {
  await client.close();
}
