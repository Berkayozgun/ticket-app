import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { createApp } from '../src/backend/app.js';
import { loadConfig } from '../src/backend/config.js';
import { ensureUserEmailUniqueIndex } from '../src/backend/db.js';
import { createMockDb } from './helpers/mockDb.js';

const TEST_JWT_SECRET = 'test-only-jwt-secret-key-at-least-32-chars';

function buildTestContext() {
  const db = createMockDb();
  const config = loadConfig({
    NODE_ENV: 'test',
    PORT: '3001',
    JWT_SECRET: TEST_JWT_SECRET,
    JWT_EXPIRES_IN: '1h',
    CORS_ORIGIN: 'http://localhost:5173',
  });
  const app = createApp({ getDb: () => db, config });
  return { app, db, config };
}

const sampleUserPayload = {
  email: 'alice@example.com',
  password: 'StrongPassword123!',
  ad: 'Alice',
  soyad: 'Tester',
  tcNo: '12345678901',
  gender: 'female',
  dob: '1998-05-15T00:00:00.000Z',
};

describe('Configuration & JWT Secret Strength', () => {
  it('throws when JWT_SECRET is missing', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/JWT_SECRET environment variable is required/);
  });

  it('throws when JWT_SECRET is empty whitespace', () => {
    expect(() => loadConfig({ JWT_SECRET: '    ' })).toThrow(/JWT_SECRET environment variable is required/);
  });

  it('throws when JWT_SECRET is shorter than 32 bytes without leaking the secret', () => {
    const weakSecret = 'short-secret-16b';
    expect(() => loadConfig({ JWT_SECRET: weakSecret })).toThrow(/at least 32 bytes/);
    try {
      loadConfig({ JWT_SECRET: weakSecret });
    } catch (err) {
      expect(err.message).not.toContain(weakSecret);
    }
  });

  it('accepts a JWT_SECRET of at least 32 bytes', () => {
    const cfg = loadConfig({ JWT_SECRET: TEST_JWT_SECRET });
    expect(cfg.jwtSecret).toBe(TEST_JWT_SECRET);
  });
});

describe('Authentication & User Data Protection', () => {
  let app;

  beforeEach(async () => {
    ({ app } = buildTestContext());
    await request(app).post('/auth/register').send(sampleUserPayload).expect(201);
  });

  it('logs in with valid credentials and returns JWT + sanitized user', async () => {
    const res = await request(app)
      .post('/auth/login')
      .send({ email: sampleUserPayload.email, password: sampleUserPayload.password })
      .expect(200);

    expect(res.body.success).toBe(true);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.user).toMatchObject({
      email: sampleUserPayload.email,
      ad: sampleUserPayload.ad,
      soyad: sampleUserPayload.soyad,
      role: 'user',
    });
    expect(res.body.user.password).toBeUndefined();
    expect(res.body.user.tcNo).toBeUndefined();
  });

  it('rejects login with invalid credentials', async () => {
    const res = await request(app)
      .post('/auth/login')
      .send({ email: sampleUserPayload.email, password: 'WrongPassword!' })
      .expect(401);

    expect(res.body.token).toBeUndefined();
  });

  it('returns 401 on GET /auth/me without a token', async () => {
    await request(app).get('/auth/me').expect(401);
  });

  it('accepts a valid token on GET /auth/me and never returns password or tcNo', async () => {
    const loginRes = await request(app)
      .post('/auth/login')
      .send({ email: sampleUserPayload.email, password: sampleUserPayload.password })
      .expect(200);

    const meRes = await request(app)
      .get('/auth/me')
      .set('Authorization', `Bearer ${loginRes.body.token}`)
      .expect(200);

    expect(meRes.body.user.email).toBe(sampleUserPayload.email);
    expect(meRes.body.user.password).toBeUndefined();
    expect(meRes.body.user.tcNo).toBeUndefined();
  });

  it('rejects invalid and expired tokens on GET /auth/me', async () => {
    await request(app)
      .get('/auth/me')
      .set('Authorization', 'Bearer invalid.jwt.token')
      .expect(401);

    const expiredToken = jwt.sign(
      { sub: new ObjectId().toString(), role: 'user' },
      TEST_JWT_SECRET,
      { algorithm: 'HS256', expiresIn: -10 }
    );

    await request(app)
      .get('/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`)
      .expect(401);
  });

  it('does not expose removed GET /auth/user endpoint', async () => {
    await request(app)
      .get('/auth/user')
      .query({ email: sampleUserPayload.email })
      .expect(404);
  });
});

describe('Email Uniqueness & Duplicate Key Handling', () => {
  it('creates unique index when no duplicates exist and blocks concurrent duplicate registration', async () => {
    const { app, db } = buildTestContext();
    const indexResult = await ensureUserEmailUniqueIndex(db);
    expect(indexResult).toEqual({ created: true, duplicatesFound: 0 });

    const attempts = await Promise.all([
      request(app).post('/auth/register').send(sampleUserPayload),
      request(app).post('/auth/register').send({ ...sampleUserPayload, email: 'ALICE@example.com' }),
    ]);

    const statuses = attempts.map((r) => r.status).sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);
    expect(db.collections.users).toHaveLength(1);
  });

  it('skips unique index creation without deleting users if duplicate emails already exist', async () => {
    const { db } = buildTestContext();
    await db.collection('users').insertOne({ email: 'dup@example.com', role: 'user' });
    await db.collection('users').insertOne({ email: 'DUP@example.com', role: 'user' });

    const result = await ensureUserEmailUniqueIndex(db);
    expect(result).toEqual({ created: false, duplicatesFound: 1 });
    expect(db.collections.users).toHaveLength(2);
  });
});

describe('Authorization & Role Enforcement', () => {
  let app;
  let db;

  beforeEach(() => {
    ({ app, db } = buildTestContext());
  });

  it('prevents public registration from assigning admin or isAdmin', async () => {
    await request(app)
      .post('/auth/register')
      .send({ ...sampleUserPayload, role: 'admin' })
      .expect(400);

    await request(app)
      .post('/auth/register')
      .send({ ...sampleUserPayload, isAdmin: true })
      .expect(400);

    const validRes = await request(app)
      .post('/auth/register')
      .send(sampleUserPayload)
      .expect(201);

    expect(validRes.body.user.role).toBe('user');
  });

  it('returns 401 for unauthenticated admin trip creation', async () => {
    await request(app)
      .post('/api/trips/add')
      .send({
        departure: 'Istanbul',
        destination: 'Ankara',
        date: '2026-12-01',
        availableSeats: 20,
        price: 500,
      })
      .expect(401);
  });

  it('returns 403 for authenticated non-admin trip creation', async () => {
    await request(app).post('/auth/register').send(sampleUserPayload).expect(201);
    const loginRes = await request(app)
      .post('/auth/login')
      .send({ email: sampleUserPayload.email, password: sampleUserPayload.password })
      .expect(200);

    await request(app)
      .post('/api/trips/add')
      .set('Authorization', `Bearer ${loginRes.body.token}`)
      .send({
        departure: 'Istanbul',
        destination: 'Ankara',
        date: '2026-12-01',
        availableSeats: 20,
        price: 500,
      })
      .expect(403);
  });

  it('allows authorized admin trip creation', async () => {
    await request(app).post('/auth/register').send(sampleUserPayload).expect(201);
    await db.collection('users').updateOne(
      { email: sampleUserPayload.email },
      { $set: { role: 'admin' } }
    );

    const loginRes = await request(app)
      .post('/auth/login')
      .send({ email: sampleUserPayload.email, password: sampleUserPayload.password })
      .expect(200);

    const addRes = await request(app)
      .post('/api/trips/add')
      .set('Authorization', `Bearer ${loginRes.body.token}`)
      .send({
        departure: 'Istanbul',
        destination: 'Ankara',
        date: '2026-12-01',
        availableSeats: 20,
        price: 500,
      })
      .expect(201);

    expect(addRes.body.success).toBe(true);
    expect(addRes.body.tripId).toBeDefined();
  });
});

describe('Trip & Seat Ownership Authorization', () => {
  let app;
  let db;
  let userAToken;
  let userBToken;
  let adminToken;
  let tripId;

  beforeEach(async () => {
    ({ app, db } = buildTestContext());

    await request(app).post('/auth/register').send(sampleUserPayload).expect(201);
    const loginA = await request(app)
      .post('/auth/login')
      .send({ email: sampleUserPayload.email, password: sampleUserPayload.password })
      .expect(200);
    userAToken = loginA.body.token;

    const userBPayload = {
      ...sampleUserPayload,
      email: 'bob@example.com',
      tcNo: '11122233344',
    };
    await request(app).post('/auth/register').send(userBPayload).expect(201);
    const loginB = await request(app)
      .post('/auth/login')
      .send({ email: userBPayload.email, password: userBPayload.password })
      .expect(200);
    userBToken = loginB.body.token;

    const adminPayload = {
      ...sampleUserPayload,
      email: 'admin@example.com',
      tcNo: '98765432109',
    };
    await request(app).post('/auth/register').send(adminPayload).expect(201);
    await db.collection('users').updateOne(
      { email: adminPayload.email },
      { $set: { role: 'admin' } }
    );
    const adminLogin = await request(app)
      .post('/auth/login')
      .send({ email: adminPayload.email, password: adminPayload.password })
      .expect(200);
    adminToken = adminLogin.body.token;

    const tripRes = await request(app)
      .post('/api/trips/add')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        departure: 'Istanbul',
        destination: 'Izmir',
        date: '2026-12-10',
        availableSeats: 10,
        price: 450,
      })
      .expect(201);
    tripId = String(tripRes.body.tripId);
  });

  it('rejects invalid ObjectId values', async () => {
    await request(app).get('/api/trips/not-a-valid-id').expect(400);

    await request(app)
      .post('/api/trips/updateSeatStatus')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ tripId: 'not-a-valid-id', seatIndex: 0, isOccupied: true })
      .expect(400);
  });

  it('rejects negative seat counts on trip creation', async () => {
    await request(app)
      .post('/api/trips/add')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        departure: 'Istanbul',
        destination: 'Izmir',
        date: '2026-12-10',
        availableSeats: -5,
        price: 450,
      })
      .expect(400);
  });

  it('rejects invalid or out-of-bounds seat indexes', async () => {
    await request(app)
      .post('/api/trips/updateSeatStatus')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ tripId, seatIndex: -1, isOccupied: true })
      .expect(400);

    await request(app)
      .post('/api/trips/updateSeatStatus')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ tripId, seatIndex: 99, isOccupied: true })
      .expect(400);
  });

  it('allows User A to reserve a seat, blocks User B from releasing it, and allows owner or admin to release it', async () => {
    await request(app)
      .post('/api/trips/updateSeatStatus')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ tripId, seatIndex: 2, isOccupied: true })
      .expect(200);

    let tripDoc = await db.collection('trips').findOne({ _id: new ObjectId(tripId) });
    expect(tripDoc.availableSeats).toBe(9);
    expect(tripDoc.seatStatus[2]).toBe(true);

    // User B cannot release User A's seat
    await request(app)
      .post('/api/trips/updateSeatStatus')
      .set('Authorization', `Bearer ${userBToken}`)
      .send({ tripId, seatIndex: 2, isOccupied: false })
      .expect(403);

    // Owner (User A) can release their own seat and availableSeats syncs back
    await request(app)
      .post('/api/trips/updateSeatStatus')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ tripId, seatIndex: 2, isOccupied: false })
      .expect(200);

    tripDoc = await db.collection('trips').findOne({ _id: new ObjectId(tripId) });
    expect(tripDoc.availableSeats).toBe(10);
    expect(tripDoc.seatStatus[2]).toBe(false);

    // Releasing an already unoccupied seat returns 409
    await request(app)
      .post('/api/trips/updateSeatStatus')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ tripId, seatIndex: 2, isOccupied: false })
      .expect(409);

    // User A reserves again, Admin can release it
    await request(app)
      .post('/api/trips/updateSeatStatus')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ tripId, seatIndex: 3, isOccupied: true })
      .expect(200);

    await request(app)
      .post('/api/trips/updateSeatStatus')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ tripId, seatIndex: 3, isOccupied: false })
      .expect(200);
  });

  it('prevents booking an already occupied seat and keeps availableSeats synchronized', async () => {
    await request(app)
      .post('/api/trips/updateSeatStatus')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ tripId, seatIndex: 1, isOccupied: true })
      .expect(200);

    await request(app)
      .post('/api/trips/updateSeatStatus')
      .set('Authorization', `Bearer ${userBToken}`)
      .send({ tripId, seatIndex: 1, isOccupied: true })
      .expect(409);

    const tripDoc = await db.collection('trips').findOne({ _id: new ObjectId(tripId) });
    expect(tripDoc.availableSeats).toBe(9);
  });

  it('preserves integrity under concurrent seat booking attempts', async () => {
    const attempts = await Promise.all([
      request(app)
        .post('/api/trips/updateSeatStatus')
        .set('Authorization', `Bearer ${userAToken}`)
        .send({ tripId, seatIndex: 4, isOccupied: true }),
      request(app)
        .post('/api/trips/updateSeatStatus')
        .set('Authorization', `Bearer ${userBToken}`)
        .send({ tripId, seatIndex: 4, isOccupied: true }),
    ]);

    const statuses = attempts.map((r) => r.status).sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const tripDoc = await db.collection('trips').findOne({ _id: new ObjectId(tripId) });
    expect(tripDoc.availableSeats).toBe(9);
  });

  it('handles legacy reservations without seatOwners safely (blocks non-admin release, allows admin release)', async () => {
    const legacyInsert = await db.collection('trips').insertOne({
      departure: 'Ankara',
      destination: 'Antalya',
      date: '2026-12-15',
      availableSeats: 3,
      price: 300,
      seatStatus: [true, true, false, false, false],
    });
    const legacyTripId = String(legacyInsert.insertedId);

    // Regular user cannot release a legacy occupied seat with unknown owner
    await request(app)
      .post('/api/trips/updateSeatStatus')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ tripId: legacyTripId, seatIndex: 0, isOccupied: false })
      .expect(403);

    // Regular user can still reserve an available legacy seat
    await request(app)
      .post('/api/trips/updateSeatStatus')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ tripId: legacyTripId, seatIndex: 2, isOccupied: true })
      .expect(200);

    // Admin can release a legacy occupied seat
    await request(app)
      .post('/api/trips/updateSeatStatus')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ tripId: legacyTripId, seatIndex: 0, isOccupied: false })
      .expect(200);

    const legacyDoc = await db.collection('trips').findOne({ _id: new ObjectId(legacyTripId) });
    expect(legacyDoc.seatStatus[0]).toBe(false);
    expect(legacyDoc.seatStatus[2]).toBe(true);
    expect(legacyDoc.availableSeats).toBe(3);
  });
});

describe('CORS Origin Enforcement', () => {
  it('grants access to configured origins and denies unconfigured origins', async () => {
    const { app } = buildTestContext();

    const allowedRes = await request(app)
      .get('/api/trips')
      .set('Origin', 'http://localhost:5173')
      .expect(200);
    expect(allowedRes.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    const deniedRes = await request(app)
      .get('/api/trips')
      .set('Origin', 'https://evil.example.com')
      .expect(200);
    expect(deniedRes.headers['access-control-allow-origin']).toBeUndefined();
  });
});
