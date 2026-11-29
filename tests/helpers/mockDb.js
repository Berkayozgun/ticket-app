import { ObjectId } from 'mongodb';

function matchesQuery(doc, query) {
  for (const [key, expected] of Object.entries(query)) {
    if (key.includes('.')) {
      const parts = key.split('.');
      let cur = doc;
      for (const part of parts) {
        if (cur == null) {
          cur = undefined;
          break;
        }
        cur = cur[part];
      }
      if (cur !== expected) return false;
    } else if (expected instanceof ObjectId) {
      if (String(doc[key]) !== String(expected)) return false;
    } else if (doc[key] !== expected) {
      return false;
    }
  }
  return true;
}

function applyProjection(doc, projection) {
  if (!projection) return { ...doc };
  const copy = { ...doc };
  for (const [key, val] of Object.entries(projection)) {
    if (val === 0) {
      delete copy[key];
    }
  }
  return copy;
}

function applySet(doc, setObj) {
  for (const [key, value] of Object.entries(setObj)) {
    if (key.includes('.')) {
      const parts = key.split('.');
      let cur = doc;
      for (let i = 0; i < parts.length - 1; i++) {
        if (cur[parts[i]] == null) {
          cur[parts[i]] = {};
        }
        cur = cur[parts[i]];
      }
      cur[parts[parts.length - 1]] = value;
    } else {
      doc[key] = value;
    }
  }
}

function applyInc(doc, incObj) {
  for (const [key, delta] of Object.entries(incObj)) {
    doc[key] = (typeof doc[key] === 'number' ? doc[key] : 0) + delta;
  }
}

export function createMockDb() {
  const collections = {
    users: [],
    trips: [],
  };
  const uniqueEmailEnforced = { users: false };

  return {
    collections,
    collection(name) {
      if (!collections[name]) {
        collections[name] = [];
      }
      const rows = collections[name];

      return {
        async findOne(query, options = {}) {
          const found = rows.find((doc) => matchesQuery(doc, query));
          return found ? applyProjection(found, options.projection) : null;
        },
        find(query = {}) {
          return {
            async toArray() {
              return rows.filter((doc) => matchesQuery(doc, query)).map((d) => ({ ...d }));
            },
          };
        },
        async insertOne(doc) {
          if (name === 'users' && uniqueEmailEnforced.users && doc.email) {
            const exists = rows.some((r) => r.email === doc.email);
            if (exists) {
              const dupErr = new Error('E11000 duplicate key error');
              dupErr.code = 11000;
              throw dupErr;
            }
          }
          const _id = doc._id || new ObjectId();
          const stored = { ...doc, _id };
          rows.push(stored);
          return { insertedId: _id };
        },
        async updateOne(query, update) {
          const found = rows.find((doc) => matchesQuery(doc, query));
          if (!found) {
            return { matchedCount: 0, modifiedCount: 0 };
          }
          if (update.$set) {
            applySet(found, update.$set);
          }
          if (update.$inc) {
            applyInc(found, update.$inc);
          }
          return { matchedCount: 1, modifiedCount: 1 };
        },
        async createIndex(keys, options = {}) {
          if (name === 'users' && keys.email === 1 && options.unique) {
            uniqueEmailEnforced.users = true;
          }
          return options.name || 'index';
        },
        aggregate() {
          return {
            async toArray() {
              const counts = new Map();
              for (const row of rows) {
                const key = String(row.email || '').toLowerCase();
                counts.set(key, (counts.get(key) || 0) + 1);
              }
              return Array.from(counts.entries())
                .filter(([, count]) => count > 1)
                .map(([_id, count]) => ({ _id, count }));
            },
          };
        },
      };
    },
  };
}
