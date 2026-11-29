import { z } from 'zod';
import { ObjectId } from 'mongodb';

const objectIdString = z
  .string()
  .trim()
  .refine((val) => ObjectId.isValid(val), { message: 'Invalid ObjectId' });

const validDateString = z
  .string()
  .trim()
  .min(1, 'Date is required')
  .refine((val) => !Number.isNaN(Date.parse(val)), { message: 'Invalid date format' });

export const registerSchema = z
  .object({
    email: z.string().trim().email('Invalid email format').max(254),
    password: z.string().min(8, 'Password must be at least 8 characters').max(128),
    ad: z.string().trim().min(1, 'First name is required').max(100),
    soyad: z.string().trim().min(1, 'Last name is required').max(100),
    tcNo: z
      .string()
      .trim()
      .regex(/^\d{11}$/, 'National ID must be 11 digits'),
    gender: z.enum(['male', 'female', 'other', 'Erkek', 'Kadın', 'Diğer']),
    dob: validDateString,
  })
  .strict();

export const loginSchema = z
  .object({
    email: z.string().trim().email('Invalid email format').max(254),
    password: z.string().min(1, 'Password is required').max(128),
  })
  .strict();

export const addTripSchema = z
  .object({
    departure: z.string().trim().min(1, 'Departure is required').max(100),
    destination: z.string().trim().min(1, 'Destination is required').max(100),
    date: validDateString,
    availableSeats: z.number().int().min(1, 'availableSeats must be at least 1').max(200),
    price: z.number().finite().min(0, 'price cannot be negative').max(1_000_000),
  })
  .strict();

export const updateSeatStatusSchema = z
  .object({
    tripId: objectIdString,
    seatIndex: z.number().int().min(0, 'seatIndex must be >= 0').max(199),
    isOccupied: z.boolean(),
  })
  .strict();

export function validateBody(schema) {
  return function validateRequestBody(req, res, next) {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation failed',
        details: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }
    req.body = parsed.data;
    return next();
  };
}
