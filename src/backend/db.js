export async function ensureUserEmailUniqueIndex(db) {
  const usersCollection = db.collection('users');

  const duplicates = await usersCollection
    .aggregate([
      { $group: { _id: { $toLower: '$email' }, count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
    ])
    .toArray();

  if (duplicates.length > 0) {
    console.warn(
      `WARNING: Found ${duplicates.length} duplicate normalized email group(s) in users collection; skipping automatic unique index creation.`
    );
    return { created: false, duplicatesFound: duplicates.length };
  }

  await usersCollection.createIndex(
    { email: 1 },
    { unique: true, name: 'users_email_unique' }
  );

  return { created: true, duplicatesFound: 0 };
}
