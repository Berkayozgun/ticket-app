import express from 'express';
import cors from 'cors';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import {
  createAuthenticateJWT,
  requireRole,
  sanitizeUser,
} from './middleware/auth.js';
import {
  addTripSchema,
  loginSchema,
  registerSchema,
  updateSeatStatusSchema,
  validateBody,
} from './validation/schemas.js';

export function createApp({ getDb, config }) {
  const app = express();

  const corsOptions = {
    origin(origin, callback) {
      if (!origin) {
        return callback(null, true);
      }
      if (config.corsOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  };

  app.use(cors(corsOptions));
  app.options('*', cors(corsOptions));
  app.use(express.json({ limit: '100kb' }));

  const authenticateJWT = createAuthenticateJWT({
    jwtSecret: config.jwtSecret,
    getDb,
  });

  app.post('/auth/register', validateBody(registerSchema), async (req, res) => {
    try {
      const db = getDb();
      if (!db) {
        return res.status(500).json({ error: 'Internal Server Error' });
      }

      const { email, password, ad, soyad, tcNo, gender, dob } = req.body;
      const normalizedEmail = email.toLowerCase();
      const usersCollection = db.collection('users');

      const existingUser = await usersCollection.findOne({ email: normalizedEmail });
      if (existingUser) {
        return res.status(409).json({ error: 'User with this email already exists' });
      }

      const hashedPassword = await bcrypt.hash(password, 10);
      const newUser = {
        email: normalizedEmail,
        password: hashedPassword,
        ad,
        soyad,
        tcNo,
        gender,
        dob,
        role: 'user',
      };

      const result = await usersCollection.insertOne(newUser);
      return res.status(201).json({
        success: true,
        message: 'User registered successfully',
        user: sanitizeUser({ _id: result.insertedId, ...newUser }),
      });
    } catch (error) {
      if (error && error.code === 11000) {
        return res.status(409).json({ error: 'User with this email already exists' });
      }
      return res.status(500).json({ error: 'Internal Server Error' });
    }
  });

  app.post('/auth/login', validateBody(loginSchema), async (req, res) => {
    try {
      const db = getDb();
      if (!db) {
        return res.status(500).json({ error: 'Internal Server Error' });
      }

      const { email, password } = req.body;
      const normalizedEmail = email.toLowerCase();
      const usersCollection = db.collection('users');
      const user = await usersCollection.findOne({ email: normalizedEmail });

      if (!user) {
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      const passwordMatch = await bcrypt.compare(password, user.password);
      if (!passwordMatch) {
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      const role = user.role || 'user';
      const token = jwt.sign(
        { sub: String(user._id), role },
        config.jwtSecret,
        { algorithm: 'HS256', expiresIn: config.jwtExpiresIn }
      );

      return res.json({
        success: true,
        message: 'Login successful',
        token,
        user: sanitizeUser(user),
      });
    } catch {
      return res.status(500).json({ error: 'Internal Server Error' });
    }
  });

  app.get('/auth/me', authenticateJWT, (req, res) => {
    return res.json({ user: req.user });
  });

  app.get('/api/trips', async (req, res) => {
    try {
      const db = getDb();
      if (!db) {
        return res.status(500).json({ error: 'Internal Server Error' });
      }
      const trips = await db.collection('trips').find({}).toArray();
      return res.json(trips);
    } catch {
      return res.status(500).json({ error: 'Failed to fetch trips' });
    }
  });

  app.get('/api/trips/:id', async (req, res) => {
    try {
      if (!ObjectId.isValid(req.params.id)) {
        return res.status(400).json({ error: 'Invalid trip ID' });
      }
      const db = getDb();
      if (!db) {
        return res.status(500).json({ error: 'Internal Server Error' });
      }
      const trip = await db.collection('trips').findOne({ _id: new ObjectId(req.params.id) });
      if (!trip) {
        return res.status(404).json({ error: 'Trip not found' });
      }
      return res.json(trip);
    } catch {
      return res.status(500).json({ error: 'Failed to fetch trip details' });
    }
  });

  app.post(
    '/api/trips/add',
    authenticateJWT,
    requireRole('admin'),
    validateBody(addTripSchema),
    async (req, res) => {
      try {
        const db = getDb();
        if (!db) {
          return res.status(500).json({ error: 'Internal Server Error' });
        }

        const { departure, destination, date, availableSeats, price } = req.body;
        const newTrip = {
          departure,
          destination,
          date,
          availableSeats,
          price,
          seatStatus: Array(availableSeats).fill(false),
          seatOwners: Array(availableSeats).fill(null),
        };

        const result = await db.collection('trips').insertOne(newTrip);
        return res.status(201).json({
          success: true,
          message: 'Trip added successfully',
          tripId: result.insertedId,
        });
      } catch {
        return res.status(500).json({ error: 'Internal Server Error' });
      }
    }
  );

  app.post(
    '/api/trips/updateSeatStatus',
    authenticateJWT,
    validateBody(updateSeatStatusSchema),
    async (req, res) => {
      try {
        const db = getDb();
        if (!db) {
          return res.status(500).json({ error: 'Internal Server Error' });
        }

        const { tripId, seatIndex, isOccupied } = req.body;
        const userId = req.user.id;
        const isAdmin = req.user.role === 'admin';
        const objectId = new ObjectId(tripId);
        const tripsCollection = db.collection('trips');

        const trip = await tripsCollection.findOne({ _id: objectId });
        if (!trip) {
          return res.status(404).json({ error: 'Trip not found' });
        }

        if (!Array.isArray(trip.seatStatus) || seatIndex < 0 || seatIndex >= trip.seatStatus.length) {
          return res.status(400).json({ error: 'Invalid seat index' });
        }

        if (isOccupied) {
          const updateResult = await tripsCollection.updateOne(
            { _id: objectId, [`seatStatus.${seatIndex}`]: false },
            {
              $set: {
                [`seatStatus.${seatIndex}`]: true,
                [`seatOwners.${seatIndex}`]: userId,
              },
              $inc: { availableSeats: -1 },
            }
          );
          if (updateResult.matchedCount === 0) {
            return res.status(409).json({ error: 'Seat is already occupied' });
          }
        } else {
          if (trip.seatStatus[seatIndex] !== true) {
            return res.status(409).json({ error: 'Seat is already unoccupied' });
          }

          const currentOwner = trip.seatOwners?.[seatIndex] ?? null;
          if (currentOwner === null) {
            if (!isAdmin) {
              return res.status(403).json({
                error: 'Forbidden: legacy reservation has no owner; admin required',
              });
            }
          } else if (currentOwner !== userId && !isAdmin) {
            return res.status(403).json({
              error: 'Forbidden: you do not own this seat reservation',
            });
          }

          const releaseFilter = isAdmin
            ? { _id: objectId, [`seatStatus.${seatIndex}`]: true }
            : { _id: objectId, [`seatStatus.${seatIndex}`]: true, [`seatOwners.${seatIndex}`]: userId };

          const releaseResult = await tripsCollection.updateOne(releaseFilter, {
            $set: {
              [`seatStatus.${seatIndex}`]: false,
              [`seatOwners.${seatIndex}`]: null,
            },
            $inc: { availableSeats: 1 },
          });

          if (releaseResult.matchedCount === 0) {
            return res.status(409).json({ error: 'Seat state changed concurrently' });
          }
        }

        return res.json({ success: true, message: 'Seat status updated successfully' });
      } catch {
        return res.status(500).json({ error: 'Internal Server Error' });
      }
    }
  );

  app.use((err, _req, res, _next) => {
    if (err instanceof SyntaxError && 'body' in err) {
      return res.status(400).json({ error: 'Malformed JSON payload' });
    }
    return res.status(500).json({ error: 'Internal Server Error' });
  });

  return app;
}
