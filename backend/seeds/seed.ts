import * as bcrypt from 'bcrypt';
import { pool } from '../src/db/pool';
import { logger } from '../src/utils/logger';

async function seed() {
  const client = await pool.connect();
  try {
    // Hash passwords
    const aliceHash = await bcrypt.hash('Alice@12345', 12);
    const bobHash = await bcrypt.hash('Bob@12345', 12);
    const charlieHash = await bcrypt.hash('Charlie@12345', 12);

    await client.query('BEGIN');

    // Insert users
    await client.query(`
      INSERT INTO users (email, username, password_hash, full_name, is_verified)
      VALUES
        ('alice@example.com', 'alice', $1, 'Alice Admin', true),
        ('bob@example.com', 'bob', $2, 'Bob Manager', true),
        ('charlie@example.com', 'charlie', $3, 'Charlie Member', true)
      ON CONFLICT (username) DO UPDATE SET password_hash = EXCLUDED.password_hash
    `, [aliceHash, bobHash, charlieHash]);

    const { rows: users } = await client.query(`SELECT id, username FROM users WHERE username IN ('alice','bob','charlie')`);
    const alice = users.find((u: { username: string }) => u.username === 'alice');
    const bob = users.find((u: { username: string }) => u.username === 'bob');
    const charlie = users.find((u: { username: string }) => u.username === 'charlie');

    // Create workspace
    await client.query(`
      INSERT INTO workspaces (name, slug, owner_id)
      VALUES ('Test Workspace', 'test-workspace', $1)
      ON CONFLICT (slug) DO NOTHING
    `, [alice.id]);

    const { rows: [ws] } = await client.query(`SELECT id FROM workspaces WHERE slug = 'test-workspace'`);

    // Add members
    await client.query(`
      INSERT INTO workspace_members (workspace_id, user_id, role)
      VALUES ($1, $2, 'admin'), ($1, $3, 'manager'), ($1, $4, 'member')
      ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role
    `, [ws.id, alice.id, bob.id, charlie.id]);

    // Create project
    await client.query(`
      INSERT INTO projects (workspace_id, name, description, created_by)
      VALUES ($1, 'Test Project', 'Default test project', $2)
      ON CONFLICT DO NOTHING
    `, [ws.id, alice.id]);

    const { rows: [proj] } = await client.query(`SELECT id FROM projects WHERE workspace_id = $1 AND name = 'Test Project'`, [ws.id]);

    // Create boards
    await client.query(`
      INSERT INTO boards (project_id, name, position)
      VALUES ($1, 'To Do', 0), ($1, 'In Progress', 1), ($1, 'In Review', 2), ($1, 'Done', 3)
      ON CONFLICT DO NOTHING
    `, [proj.id]);

    const { rows: boards } = await client.query(`SELECT id, name FROM boards WHERE project_id = $1 ORDER BY position`, [proj.id]);
    const todoBoard = boards.find((b: { name: string }) => b.name === 'To Do');
    const inprogressBoard = boards.find((b: { name: string }) => b.name === 'In Progress');
    const inreviewBoard = boards.find((b: { name: string }) => b.name === 'In Review');
    const doneBoard = boards.find((b: { name: string }) => b.name === 'Done');

    // Create 10 tasks
    await client.query(`
      INSERT INTO tasks (board_id, title, description, assignee_id, created_by, priority, status, position)
      VALUES
        ($1, 'Setup project repository', 'Initialize git repo', $5, $5, 'high', 'todo', 65536.0),
        ($1, 'Design database schema', 'Create ERD and migrations', $6, $5, 'critical', 'todo', 131072.0),
        ($1, 'Configure Docker environment', 'Setup docker-compose', $7, $5, 'medium', 'todo', 196608.0),
        ($2, 'Implement authentication API', 'JWT-based auth', $5, $5, 'critical', 'in_progress', 65536.0),
        ($2, 'Build Kanban board UI', 'Drag and drop', $6, $6, 'high', 'in_progress', 131072.0),
        ($2, 'Add WebSocket support', 'Real-time updates', $5, $5, 'high', 'in_progress', 196608.0),
        ($3, 'User profile page', 'Edit profile', $7, $7, 'medium', 'in_review', 65536.0),
        ($3, 'Notification system', 'In-app notifications', $6, $5, 'medium', 'in_review', 131072.0),
        ($4, 'Project planning', 'Initial planning', $5, $5, 'low', 'done', 65536.0),
        ($4, 'Technology selection', 'Evaluate tech stack', $6, $6, 'low', 'done', 131072.0)
    `, [todoBoard.id, inprogressBoard.id, inreviewBoard.id, doneBoard.id, alice.id, bob.id, charlie.id]);

    await client.query('COMMIT');
    logger.info({ message: 'Seed completed successfully' });
  } catch (err) {
    await client.query('ROLLBACK');
    logger.error({ message: 'Seed failed', errorMessage: String(err) });
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

seed().catch(console.error);
