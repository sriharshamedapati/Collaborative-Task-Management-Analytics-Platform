import { Request, Response } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool';
import {
  hashPassword, generateAccessToken, generateRefreshToken,
  rotateRefreshToken, authenticateUser
} from '../services/authService';
import { successResponse, errorResponse } from '../utils/response';
import { getRedisClient } from '../utils/redis';

const registerSchema = z.object({
  email: z.string().email('Invalid email format').max(255),
  username: z.string().min(3).max(30).regex(/^[a-zA-Z0-9_]+$/, 'Username must be alphanumeric with underscores only'),
  password: z.string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
    .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
    .regex(/[0-9]/, 'Password must contain at least one digit')
    .regex(/[!@#$%^&*]/, 'Password must contain at least one special character')
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1)
});

export async function register(req: Request, res: Response) {
  const result = registerSchema.safeParse(req.body);
  if (!result.success) {
    const details = result.error.errors.map(e => ({ field: e.path[0], message: e.message }));
    return errorResponse(res, 422, 'VALIDATION_ERROR', 'Request validation failed.', details, req.requestId);
  }

  const { email, username, password } = result.data;

  // Check email uniqueness
  const { rows: emailCheck } = await pool.query('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [email]);
  if (emailCheck.length > 0) {
    return errorResponse(res, 409, 'EMAIL_ALREADY_EXISTS', 'An account with this email address already exists.', [], req.requestId);
  }

  // Check username uniqueness
  const { rows: usernameCheck } = await pool.query('SELECT id FROM users WHERE LOWER(username) = LOWER($1)', [username]);
  if (usernameCheck.length > 0) {
    return errorResponse(res, 409, 'USERNAME_ALREADY_EXISTS', 'This username is already taken.', [], req.requestId);
  }

  const passwordHash = await hashPassword(password);
  const { rows: [user] } = await pool.query(
    'INSERT INTO users (email, username, password_hash) VALUES ($1, $2, $3) RETURNING id, email, username, full_name, avatar_url, is_verified, created_at',
    [email, username, passwordHash]
  );

  const accessToken = generateAccessToken(user.id, user.email);
  const refreshToken = await generateRefreshToken(user.id);
  const expiresIn = parseInt(process.env.JWT_EXPIRES_IN || '900');

  return successResponse(res, {
    user: {
      id: user.id,
      email: user.email,
      username: user.username,
      fullName: user.full_name,
      avatarUrl: user.avatar_url,
      isVerified: user.is_verified,
      createdAt: user.created_at
    },
    tokens: { accessToken, refreshToken, expiresIn }
  }, 201, req.requestId);
}

export async function login(req: Request, res: Response) {
  // Rate limiting check
  const redis = getRedisClient();
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const rateLimitKey = `rate_limit:login:${ip}`;
  const attempts = await redis.incr(rateLimitKey);
  if (attempts === 1) {
    await redis.expire(rateLimitKey, 900);
  }

  if (attempts > 10) {
    const ttl = await redis.ttl(rateLimitKey);
    res.setHeader('Retry-After', String(ttl));
    return errorResponse(res, 429, 'RATE_LIMIT_EXCEEDED', 'Too many login attempts. Please try again later.', [], req.requestId);
  }

  const result = loginSchema.safeParse(req.body);
  if (!result.success) {
    return errorResponse(res, 422, 'VALIDATION_ERROR', 'Request validation failed.', [], req.requestId);
  }

  const { email, password } = result.data;
  const user = await authenticateUser(email, password);

  if (!user) {
    return errorResponse(res, 401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.', [], req.requestId);
  }

  const accessToken = generateAccessToken(user.id, user.email);
  const refreshToken = await generateRefreshToken(user.id);
  const expiresIn = parseInt(process.env.JWT_EXPIRES_IN || '900');

  return successResponse(res, {
    user: {
      id: user.id,
      email: user.email,
      username: user.username,
      fullName: user.full_name,
      avatarUrl: user.avatar_url
    },
    tokens: { accessToken, refreshToken, expiresIn }
  }, 200, req.requestId);
}

export async function logout(req: Request, res: Response) {
  const { refreshToken } = req.body;
  if (refreshToken) {
    await pool.query('UPDATE refresh_tokens SET is_revoked = true WHERE token = $1 AND user_id = $2', [refreshToken, req.userId]);
  }
  return successResponse(res, { message: 'Logged out successfully' }, 200, req.requestId);
}

export async function refresh(req: Request, res: Response) {
  const { refreshToken } = req.body;
  if (!refreshToken) {
    return errorResponse(res, 401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or has expired. Please log in again.', [], req.requestId);
  }

  const tokens = await rotateRefreshToken(refreshToken);
  if (!tokens) {
    return errorResponse(res, 401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or has expired. Please log in again.', [], req.requestId);
  }

  return successResponse(res, { tokens }, 200, req.requestId);
}

export async function getMe(req: Request, res: Response) {
  const { rows } = await pool.query(
    'SELECT id, email, username, full_name, avatar_url, is_verified, created_at, updated_at FROM users WHERE id = $1',
    [req.userId]
  );
  if (rows.length === 0) {
    return errorResponse(res, 404, 'RESOURCE_NOT_FOUND', 'User not found.', [], req.requestId);
  }
  const u = rows[0];
  return successResponse(res, {
    user: {
      id: u.id, email: u.email, username: u.username,
      fullName: u.full_name, avatarUrl: u.avatar_url,
      isVerified: u.is_verified, createdAt: u.created_at, updatedAt: u.updated_at
    }
  }, 200, req.requestId);
}

export async function updateMe(req: Request, res: Response) {
  const { fullName, avatarUrl } = req.body;
  const { rows } = await pool.query(
    'UPDATE users SET full_name = COALESCE($1, full_name), avatar_url = COALESCE($2, avatar_url), updated_at = NOW() WHERE id = $3 RETURNING id, email, username, full_name, avatar_url, is_verified',
    [fullName, avatarUrl, req.userId]
  );
  const u = rows[0];
  return successResponse(res, {
    user: { id: u.id, email: u.email, username: u.username, fullName: u.full_name, avatarUrl: u.avatar_url, isVerified: u.is_verified }
  }, 200, req.requestId);
}
