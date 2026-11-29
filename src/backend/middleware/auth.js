import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';

export function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: String(user._id),
    email: user.email,
    ad: user.ad,
    soyad: user.soyad,
    gender: user.gender,
    dob: user.dob,
    role: user.role || 'user',
  };
}

export function createAuthenticateJWT({ jwtSecret, getDb }) {
  return async function authenticateJWT(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
    } catch {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }

    if (!decoded || typeof decoded.sub !== 'string' || !ObjectId.isValid(decoded.sub)) {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }

    try {
      const db = getDb();
      if (!db) {
        return res.status(500).json({ error: 'Internal Server Error' });
      }

      const user = await db.collection('users').findOne(
        { _id: new ObjectId(decoded.sub) },
        { projection: { password: 0, tcNo: 0 } }
      );

      if (!user) {
        return res.status(401).json({ error: 'Invalid or expired token' });
      }

      req.user = sanitizeUser(user);
      return next();
    } catch {
      return res.status(500).json({ error: 'Internal Server Error' });
    }
  };
}

export function requireRole(...allowedRoles) {
  return function authorizeRole(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden: insufficient permissions' });
    }
    return next();
  };
}
