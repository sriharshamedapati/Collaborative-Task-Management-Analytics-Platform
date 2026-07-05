import { hashPassword, verifyPassword, generateAccessToken } from '../../src/services/authService';
import * as jwt from 'jsonwebtoken';

describe('authService - unit tests', () => {
  describe('hashPassword', () => {
    it('returns a bcrypt hash starting with $2b$', async () => {
      const hash = await hashPassword('TestPass@123');
      expect(hash).toMatch(/^\$2b\$/);
    });

    it('uses cost factor >= 12', async () => {
      const hash = await hashPassword('TestPass@123');
      const costFactor = parseInt(hash.split('$')[2]);
      expect(costFactor).toBeGreaterThanOrEqual(12);
    });
  });

  describe('verifyPassword', () => {
    it('returns true for correct password', async () => {
      const hash = await hashPassword('TestPass@123');
      const result = await verifyPassword('TestPass@123', hash);
      expect(result).toBe(true);
    });

    it('returns false for wrong password', async () => {
      const hash = await hashPassword('TestPass@123');
      const result = await verifyPassword('WrongPass@123', hash);
      expect(result).toBe(false);
    });
  });

  describe('generateAccessToken', () => {
    it('returns a valid JWT with correct sub and exp', () => {
      const userId = '123e4567-e89b-12d3-a456-426614174000';
      const email = 'test@example.com';
      const token = generateAccessToken(userId, email);

      const decoded = jwt.verify(token, process.env.JWT_SECRET!) as jwt.JwtPayload;
      expect(decoded.sub).toBe(userId);
      expect(decoded.email).toBe(email);
      expect(decoded.exp).toBeDefined();
      expect(decoded.iat).toBeDefined();
    });

    it('token expires in configured seconds', () => {
      const token = generateAccessToken('user-id', 'test@example.com');
      const decoded = jwt.decode(token) as jwt.JwtPayload;
      const ttl = decoded.exp! - decoded.iat!;
      expect(ttl).toBe(900);
    });
  });
});
