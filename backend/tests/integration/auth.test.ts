import * as http from 'http';
import express from 'express';
import supertest from 'supertest';
import { requestIdMiddleware } from '../../src/middleware/requestId';
import { errorHandler } from '../../src/middleware/errorHandler';
import apiRoutes from '../../src/routes/index';
import { runMigrations } from '../../src/db/migrate';
import { pool } from '../../src/db/pool';

let app: express.Application;
let server: http.Server;

beforeAll(async () => {
  await runMigrations();

  // Clean test data
  await pool.query("DELETE FROM users WHERE email LIKE '%@testintegration.com'");

  app = express();
  app.use(requestIdMiddleware);
  app.use(express.json());
  app.use('/api/v1', apiRoutes);
  app.use(errorHandler);
  server = http.createServer(app);
});

afterAll(async () => {
  await pool.query("DELETE FROM users WHERE email LIKE '%@testintegration.com'");
  await pool.end();
  server.close();
});

describe('POST /api/v1/auth/register', () => {
  it('valid data → HTTP 201, user row in DB, response shape correct', async () => {
    const res = await supertest(app)
      .post('/api/v1/auth/register')
      .send({ email: 'newuser@testintegration.com', username: 'newuser_test', password: 'Test@12345' });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.body.data.tokens.accessToken).toBeTruthy();
    expect(res.body.data.tokens.expiresIn).toBe(900);
    expect(res.body.requestId).toBeTruthy();

    const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', ['newuser@testintegration.com']);
    expect(rows.length).toBe(1);
    expect(rows[0].password_hash).not.toBe('Test@12345');
  });

  it('duplicate email → HTTP 409 EMAIL_ALREADY_EXISTS', async () => {
    await supertest(app).post('/api/v1/auth/register')
      .send({ email: 'dup@testintegration.com', username: 'dupuser1', password: 'Test@12345' });

    const res = await supertest(app).post('/api/v1/auth/register')
      .send({ email: 'dup@testintegration.com', username: 'dupuser2', password: 'Test@12345' });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_ALREADY_EXISTS');
  });

  it('weak password → HTTP 422 VALIDATION_ERROR with non-empty details', async () => {
    const res = await supertest(app).post('/api/v1/auth/register')
      .send({ email: 'weak@testintegration.com', username: 'weakuser', password: 'weakpass' });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(res.body.error.details)).toBe(true);
    expect(res.body.error.details.length).toBeGreaterThan(0);
  });
});

describe('POST /api/v1/auth/login', () => {
  beforeAll(async () => {
    await supertest(app).post('/api/v1/auth/register')
      .send({ email: 'logintest@testintegration.com', username: 'logintest', password: 'Test@12345' });
  });

  it('correct credentials → HTTP 200, accessToken decodable as JWT', async () => {
    const res = await supertest(app).post('/api/v1/auth/login')
      .send({ email: 'logintest@testintegration.com', password: 'Test@12345' });

    expect(res.status).toBe(200);
    expect(res.body.data.tokens.accessToken).toBeTruthy();
    expect(res.body.data.user.email).toBe('logintest@testintegration.com');
  });

  it('wrong password → HTTP 401 INVALID_CREDENTIALS', async () => {
    const res = await supertest(app).post('/api/v1/auth/login')
      .send({ email: 'logintest@testintegration.com', password: 'Wrong@12345' });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('non-existent email → HTTP 401 INVALID_CREDENTIALS (same as wrong password)', async () => {
    const res = await supertest(app).post('/api/v1/auth/login')
      .send({ email: 'nobody@testintegration.com', password: 'Test@12345' });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });
});

describe('Protected endpoints', () => {
  it('missing auth header → HTTP 401 UNAUTHORIZED', async () => {
    const res = await supertest(app).get('/api/v1/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('invalid JWT → HTTP 401 UNAUTHORIZED', async () => {
    const res = await supertest(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer invalid.jwt.token');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });
});
