import * as bcrypt from 'bcrypt';
import * as jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { pool } from '../db/pool';

const BCRYPT_COST = 12;
const DUMMY_HASH = '$2b$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJCOYz6TtxMQJCO.dummyhashx';

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_COST);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function generateAccessToken(userId: string, email: string): string {
  const expiresIn = parseInt(process.env.JWT_EXPIRES_IN || '900');
  return jwt.sign(
    { sub: userId, email },
    process.env.JWT_SECRET || 'secret',
    { expiresIn }
  );
}

export async function generateRefreshToken(userId: string): Promise<string> {
  const token = uuidv4() + '-' + uuidv4();
  const expiresInSeconds = parseInt(process.env.REFRESH_TOKEN_EXPIRES_IN || '604800');
  const expiresAt = new Date(Date.now() + expiresInSeconds * 1000);

  await pool.query(
    'INSERT INTO refresh_tokens (token, user_id, expires_at) VALUES ($1, $2, $3)',
    [token, userId, expiresAt]
  );

  return token;
}

export async function rotateRefreshToken(oldToken: string): Promise<{ accessToken: string; refreshToken: string; expiresIn: number } | null> {
  const { rows } = await pool.query(
    'SELECT * FROM refresh_tokens WHERE token = $1 AND is_revoked = false AND expires_at > NOW()',
    [oldToken]
  );

  if (rows.length === 0) return null;

  const tokenRow = rows[0];

  // Revoke old token
  await pool.query('UPDATE refresh_tokens SET is_revoked = true WHERE id = $1', [tokenRow.id]);

  // Get user
  const { rows: users } = await pool.query('SELECT id, email FROM users WHERE id = $1', [tokenRow.user_id]);
  if (users.length === 0) return null;

  const user = users[0];
  const accessToken = generateAccessToken(user.id, user.email);
  const refreshToken = await generateRefreshToken(user.id);
  const expiresIn = parseInt(process.env.JWT_EXPIRES_IN || '900');

  return { accessToken, refreshToken, expiresIn };
}

export async function findUserByEmail(email: string) {
  const { rows } = await pool.query('SELECT * FROM users WHERE LOWER(email) = LOWER($1)', [email]);
  return rows[0] || null;
}

export async function authenticateUser(email: string, password: string) {
  const user = await findUserByEmail(email);

  if (!user) {
    // Prevent timing attack: still run bcrypt
    await bcrypt.compare(password, DUMMY_HASH);
    return null;
  }

  const valid = await verifyPassword(password, user.password_hash);
  if (!valid) return null;

  return user;
}
