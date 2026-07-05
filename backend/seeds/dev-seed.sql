-- Dev seed: creates alice (admin), bob (manager), charlie (member)
-- Passwords: Alice@12345, Bob@12345, Charlie@12345 (bcrypt cost 12, real hashes)

DO $$
DECLARE
  alice_id UUID;
  bob_id UUID;
  charlie_id UUID;
  ws_id UUID;
  proj_id UUID;
  board_todo UUID;
  board_inprogress UUID;
  board_inreview UUID;
  board_done UUID;
BEGIN
  -- Insert users with REAL bcrypt cost-12 hashes
  INSERT INTO users (email, username, password_hash, full_name, is_verified)
  VALUES
    ('alice@example.com', 'alice', '$2b$12$se3Y0mYBU1/TyHZjWR4HeuJxTreubo2l1nrABsuUL7wgGQWYAZCHq', 'Alice Admin', true),
    ('bob@example.com', 'bob', '$2b$12$Ir/NPH9I1cvoepU5fk9tVOnh/xEONHxG9wMJiqExIGwcSnR//UNb.', 'Bob Manager', true),
    ('charlie@example.com', 'charlie', '$2b$12$qfq.KsVpB/u4qeBZ9ZPTKuGXuiHSKJk.Ff/1coLU8rPU.KUhZoQhC', 'Charlie Member', true)
  ON CONFLICT (username) DO NOTHING;

  SELECT id INTO alice_id FROM users WHERE username = 'alice';
  SELECT id INTO bob_id FROM users WHERE username = 'bob';
  SELECT id INTO charlie_id FROM users WHERE username = 'charlie';

  -- Create workspace
  INSERT INTO workspaces (name, slug, owner_id)
  VALUES ('Test Workspace', 'test-workspace', alice_id)
  ON CONFLICT (slug) DO NOTHING;

  SELECT id INTO ws_id FROM workspaces WHERE slug = 'test-workspace';

  -- Add members
  INSERT INTO workspace_members (workspace_id, user_id, role)
  VALUES
    (ws_id, alice_id, 'admin'),
    (ws_id, bob_id, 'manager'),
    (ws_id, charlie_id, 'member')
  ON CONFLICT (workspace_id, user_id) DO NOTHING;

  -- Create project
  INSERT INTO projects (workspace_id, name, description, created_by)
  VALUES (ws_id, 'Test Project', 'Default test project', alice_id)
  ON CONFLICT DO NOTHING;

  SELECT id INTO proj_id FROM projects WHERE workspace_id = ws_id AND name = 'Test Project';

  -- Create boards with exact names required by spec
  INSERT INTO boards (project_id, name, position)
  VALUES
    (proj_id, 'To Do', 0),
    (proj_id, 'In Progress', 1),
    (proj_id, 'In Review', 2),
    (proj_id, 'Done', 3)
  ON CONFLICT DO NOTHING;

  SELECT id INTO board_todo FROM boards WHERE project_id = proj_id AND name = 'To Do';
  SELECT id INTO board_inprogress FROM boards WHERE project_id = proj_id AND name = 'In Progress';
  SELECT id INTO board_inreview FROM boards WHERE project_id = proj_id AND name = 'In Review';
  SELECT id INTO board_done FROM boards WHERE project_id = proj_id AND name = 'Done';

  -- Create 10 tasks spread across boards
  INSERT INTO tasks (board_id, title, description, assignee_id, created_by, priority, status, position)
  VALUES
    (board_todo, 'Setup project repository', 'Initialize git repo and configure CI', alice_id, alice_id, 'high', 'todo', 65536.0),
    (board_todo, 'Design database schema', 'Create ERD and migration files', bob_id, alice_id, 'critical', 'todo', 131072.0),
    (board_todo, 'Configure Docker environment', 'Setup docker-compose for local dev', charlie_id, alice_id, 'medium', 'todo', 196608.0),
    (board_inprogress, 'Implement authentication API', 'JWT-based auth with refresh tokens', alice_id, alice_id, 'critical', 'in_progress', 65536.0),
    (board_inprogress, 'Build Kanban board UI', 'Drag and drop task management', bob_id, bob_id, 'high', 'in_progress', 131072.0),
    (board_inprogress, 'Add WebSocket support', 'Real-time board updates', alice_id, alice_id, 'high', 'in_progress', 196608.0),
    (board_inreview, 'User profile page', 'Edit profile and avatar upload', charlie_id, charlie_id, 'medium', 'in_review', 65536.0),
    (board_inreview, 'Notification system', 'In-app notifications with WebSocket', bob_id, alice_id, 'medium', 'in_review', 131072.0),
    (board_done, 'Project planning', 'Initial planning and architecture review', alice_id, alice_id, 'low', 'done', 65536.0),
    (board_done, 'Technology selection', 'Evaluate and choose tech stack', bob_id, bob_id, 'low', 'done', 131072.0);

  RAISE NOTICE 'Seed data inserted successfully';
END $$;
