export const MIN_JWT_SECRET_BYTES = 32;

export function parseCorsOrigins(rawOrigin, nodeEnv = process.env.NODE_ENV || 'development') {
  if (rawOrigin && rawOrigin.trim().length > 0) {
    return rawOrigin
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);
  }

  if (nodeEnv === 'production') {
    return [];
  }

  return ['http://localhost:5173', 'http://127.0.0.1:5173'];
}

export function loadConfig(env = process.env) {
  const jwtSecret = env.JWT_SECRET?.trim();
  if (!jwtSecret) {
    throw new Error('FATAL: JWT_SECRET environment variable is required.');
  }
  if (Buffer.byteLength(jwtSecret, 'utf8') < MIN_JWT_SECRET_BYTES) {
    throw new Error(`FATAL: JWT_SECRET must be at least ${MIN_JWT_SECRET_BYTES} bytes.`);
  }

  const nodeEnv = env.NODE_ENV || 'development';
  const port = Number(env.PORT || 3001);
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error('FATAL: PORT must be a positive integer.');
  }

  return {
    nodeEnv,
    port,
    mongoUri: env.MONGO_URI?.trim() || 'mongodb://localhost:27017',
    dbName: env.DB_NAME?.trim() || 'ticket_app',
    jwtSecret,
    jwtExpiresIn: env.JWT_EXPIRES_IN?.trim() || '1h',
    corsOrigins: parseCorsOrigins(env.CORS_ORIGIN, nodeEnv),
  };
}
