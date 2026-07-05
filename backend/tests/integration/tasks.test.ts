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
let aliceToken: string;
let charlieToken: string;
let workspaceId: string;
let boardId: string;
let charlieId: string;

beforeAll(async () => {
  await runMigrations();

  app = express();
  app.use(requestIdMiddleware);
  app.use(express.json());
  app.use('/api/v1', apiRoutes);
  app.use(errorHandler);
  server = http.createServer(app);

  // Get tokens from seeded users
  const aliceRes = await supertest(app).post('/api/v1/auth/login')
    .send({ email: 'alice@example.com', password: 'Alice@12345' });
  aliceToken = aliceRes.body.data?.tokens?.accessToken;

  const charlieRes = await supertest(app).post('/api/v1/auth/login')
    .send({ email: 'charlie@example.com', password: 'Charlie@12345' });
  charlieToken = charlieRes.body.data?.tokens?.accessToken;
  charlieId = charlieRes.body.data?.user?.id;

  // Get workspace
  const wsRes = await supertest(app).get('/api/v1/workspaces')
    .set('Authorization', `Bearer ${aliceToken}`);
  workspaceId = wsRes.body.data?.workspaces?.[0]?.id;

  // Get a board
  const projRes = await supertest(app)
    .get(`/api/v1/workspaces/${workspaceId}/projects`)
    .set('Authorization', `Bearer ${aliceToken}`);
  const projectId = projRes.body.data?.projects?.[0]?.id;

  const boardsRes = await supertest(app)
    .get(`/api/v1/projects/${projectId}/boards`)
    .set('Authorization', `Bearer ${aliceToken}`);
  boardId = boardsRes.body.data?.boards?.[0]?.id;
});

afterAll(async () => {
  await pool.end();
  server.close();
});

describe('POST /api/v1/boards/:boardId/tasks', () => {
  it('missing auth header → HTTP 401 UNAUTHORIZED', async () => {
    const res = await supertest(app).post(`/api/v1/boards/${boardId}/tasks`)
      .send({ title: 'Test task' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('charlie (member) can create task → HTTP 201', async () => {
    const res = await supertest(app)
      .post(`/api/v1/boards/${boardId}/tasks`)
      .set('Authorization', `Bearer ${charlieToken}`)
      .send({ title: 'Charlie task', priority: 'low' });

    expect(res.status).toBe(201);
    expect(res.body.data.task.status).toBe('todo');
    expect(res.body.data.task.position).toBe(65536.0);
  });

  it('non-member assigneeId → HTTP 422 with assigneeId field error', async () => {
    const fakeUserId = '00000000-0000-0000-0000-000000000001';
    const res = await supertest(app)
      .post(`/api/v1/boards/${boardId}/tasks`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ title: 'Test', assigneeId: fakeUserId });

    expect(res.status).toBe(422);
    expect(res.body.error.details[0].field).toBe('assigneeId');
  });

  it('task creation → activity_logs has task.created entry', async () => {
    const createRes = await supertest(app)
      .post(`/api/v1/boards/${boardId}/tasks`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ title: 'Activity log test task', priority: 'medium' });

    const taskId = createRes.body.data?.task?.id;
    const { rows } = await pool.query(
      "SELECT * FROM activity_logs WHERE task_id = $1 AND action = 'task.created'",
      [taskId]
    );
    expect(rows.length).toBeGreaterThanOrEqual(1);
  });

  it('task assigned → notification created for assignee', async () => {
    const createRes = await supertest(app)
      .post(`/api/v1/boards/${boardId}/tasks`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ title: 'Assigned task', assigneeId: charlieId });

    expect(createRes.status).toBe(201);
    const taskId = createRes.body.data?.task?.id;

    const { rows } = await pool.query(
      "SELECT * FROM notifications WHERE user_id = $1 AND type = 'task_assigned'",
      [charlieId]
    );
    expect(rows.length).toBeGreaterThanOrEqual(1);
  });
});

describe('PATCH /api/v1/tasks/:taskId/move', () => {
  it('moves task and updates status to in_progress', async () => {
    // Create a task first
    const createRes = await supertest(app)
      .post(`/api/v1/boards/${boardId}/tasks`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ title: 'Task to move' });

    const taskId = createRes.body.data?.task?.id;

    // Get In Progress board
    const projRes = await supertest(app)
      .get(`/api/v1/workspaces/${workspaceId}/projects`)
      .set('Authorization', `Bearer ${aliceToken}`);
    const projectId = projRes.body.data?.projects?.[0]?.id;
    const boardsRes = await supertest(app)
      .get(`/api/v1/projects/${projectId}/boards`)
      .set('Authorization', `Bearer ${aliceToken}`);
    const inProgressBoard = boardsRes.body.data?.boards?.find((b: { name: string }) => b.name === 'In Progress');

    const res = await supertest(app)
      .patch(`/api/v1/tasks/${taskId}/move`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ boardId: inProgressBoard.id, position: 98304.0 });

    expect(res.status).toBe(200);
    expect(res.body.data.task.status).toBe('in_progress');

    // Check DB
    const { rows } = await pool.query('SELECT status, board_id FROM tasks WHERE id = $1', [taskId]);
    expect(rows[0].status).toBe('in_progress');
    expect(rows[0].board_id).toBe(inProgressBoard.id);

    // Check activity log
    const { rows: logs } = await pool.query(
      "SELECT * FROM activity_logs WHERE task_id = $1 AND action = 'task.moved'",
      [taskId]
    );
    expect(logs.length).toBeGreaterThanOrEqual(1);
  });
});

describe('GET /api/v1/boards/:boardId/tasks with filters', () => {
  it('?priority=high returns only high priority tasks', async () => {
    // Create a high priority task
    await supertest(app)
      .post(`/api/v1/boards/${boardId}/tasks`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ title: 'High priority task', priority: 'high' });

    const res = await supertest(app)
      .get(`/api/v1/boards/${boardId}/tasks?priority=high`)
      .set('Authorization', `Bearer ${aliceToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.tasks.every((t: { priority: string }) => t.priority === 'high')).toBe(true);
  });

  it('pagination works correctly', async () => {
    const res = await supertest(app)
      .get(`/api/v1/boards/${boardId}/tasks?page=1&limit=2`)
      .set('Authorization', `Bearer ${aliceToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.pagination).toBeDefined();
    expect(res.body.data.pagination.limit).toBe(2);
  });
});

describe('RBAC enforcement', () => {
  it('charlie (member) trying POST /workspaces/:id/members → HTTP 403 FORBIDDEN', async () => {
    const res = await supertest(app)
      .post(`/api/v1/workspaces/${workspaceId}/members`)
      .set('Authorization', `Bearer ${charlieToken}`)
      .send({ email: 'someone@example.com', role: 'member' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});
