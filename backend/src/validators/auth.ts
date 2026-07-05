import { z } from 'zod';

const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*])/;

export const registerSchema = z.object({
  email: z.string({ required_error: 'Email is required' })
    .email('Invalid email format')
    .max(255, 'Email cannot exceed 255 characters'),
  username: z.string({ required_error: 'Username is required' })
    .min(3, 'Username must be at least 3 characters')
    .max(30, 'Username cannot exceed 30 characters')
    .regex(/^[a-zA-Z0-9_]+$/, 'Username must only contain alphanumeric characters and underscores'),
  password: z.string({ required_error: 'Password is required' })
    .min(8, 'Password must be at least 8 characters')
    .refine((val) => passwordRegex.test(val), {
      message: 'Password must contain at least one uppercase letter, one lowercase letter, one digit, and one special character from !@#$%^&*.'
    })
});

export const loginSchema = z.object({
  email: z.string({ required_error: 'Email is required' }).email('Invalid email format'),
  password: z.string({ required_error: 'Password is required' })
});

export const updateProfileSchema = z.object({
  fullName: z.string().max(255).nullable().optional(),
  avatarUrl: z.string().url('Invalid URL format').max(500).nullable().optional(),
  password: z.string().min(8).refine((val) => passwordRegex.test(val), {
    message: 'Password must contain at least one uppercase letter, one lowercase letter, one digit, and one special character from !@#$%^&*.'
  }).optional()
});
