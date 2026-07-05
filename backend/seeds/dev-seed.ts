import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding database...');

  // Hash passwords
  const saltRounds = 12;
  const hashAlice = await bcrypt.hash('Alice@12345', saltRounds);
  const hashBob = await bcrypt.hash('Bob@12345', saltRounds);
  const hashCharlie = await bcrypt.hash('Charlie@12345', saltRounds);

  // 1. Create Users
  const alice = await prisma.user.upsert({
    where: { username: 'alice' },
    update: {},
    create: {
      email: 'alice@example.com',
      username: 'alice',
      passwordHash: hashAlice,
      fullName: 'Alice Admin',
      isVerified: true,
    },
  });

  const bob = await prisma.user.upsert({
    where: { username: 'bob' },
    update: {},
    create: {
      email: 'bob@example.com',
      username: 'bob',
      passwordHash: hashBob,
      fullName: 'Bob Manager',
      isVerified: true,
    },
  });

  const charlie = await prisma.user.upsert({
    where: { username: 'charlie' },
    update: {},
    create: {
      email: 'charlie@example.com',
      username: 'charlie',
      passwordHash: hashCharlie,
      fullName: 'Charlie Member',
      isVerified: true,
    },
  });

  console.log('Users seeded:', { alice: alice.id, bob: bob.id, charlie: charlie.id });

  // 2. Create Workspace
  const workspace = await prisma.workspace.upsert({
    where: { slug: 'test-workspace' },
    update: {},
    create: {
      name: 'Test Workspace',
      slug: 'test-workspace',
      ownerId: alice.id,
    },
  });

  console.log('Workspace seeded:', workspace.slug);

  // 3. Create memberships: alice = admin, bob = manager, charlie = member
  await prisma.workspaceMember.upsert({
    where: { workspaceId_userId: { workspaceId: workspace.id, userId: alice.id } },
    update: { role: 'admin' },
    create: {
      workspaceId: workspace.id,
      userId: alice.id,
      role: 'admin',
    },
  });

  await prisma.workspaceMember.upsert({
    where: { workspaceId_userId: { workspaceId: workspace.id, userId: bob.id } },
    update: { role: 'manager' },
    create: {
      workspaceId: workspace.id,
      userId: bob.id,
      role: 'manager',
    },
  });

  await prisma.workspaceMember.upsert({
    where: { workspaceId_userId: { workspaceId: workspace.id, userId: charlie.id } },
    update: { role: 'member' },
    create: {
      workspaceId: workspace.id,
      userId: charlie.id,
      role: 'member',
    },
  });

  console.log('Workspace Memberships seeded');

  // Insert initial activity logs for memberships
  await prisma.activityLog.createMany({
    data: [
      { workspaceId: workspace.id, actorId: alice.id, action: 'member.invited', metadata: { email: alice.email, role: 'admin' } },
      { workspaceId: workspace.id, actorId: alice.id, action: 'member.invited', metadata: { email: bob.email, role: 'manager' } },
      { workspaceId: workspace.id, actorId: alice.id, action: 'member.invited', metadata: { email: charlie.email, role: 'member' } },
    ]
  });

  // 4. Create Project "Test Project"
  const project = await prisma.project.create({
    data: {
      workspaceId: workspace.id,
      name: 'Test Project',
      description: 'The default project for testing',
      createdBy: alice.id,
    },
  });

  console.log('Project seeded:', project.name);

  // 5. Create Boards: To Do, In Progress, In Review, Done
  const boardNames = ['To Do', 'In Progress', 'In Review', 'Done'];
  const boards = [];
  for (let i = 0; i < boardNames.length; i++) {
    const board = await prisma.board.create({
      data: {
        projectId: project.id,
        name: boardNames[i],
        position: i,
      },
    });
    boards.push(board);
  }

  console.log('Boards seeded:', boards.map(b => b.name));

  const todoBoard = boards[0];
  const inProgressBoard = boards[1];
  const inReviewBoard = boards[2];
  const doneBoard = boards[3];

  // 6. Create 10 tasks spread across the boards
  // Let's set the position: first is 65536, second is 131072, third is 196608
  const taskData = [
    // To Do tasks
    { boardId: todoBoard.id, title: 'Task One', description: 'Description 1', assigneeId: charlie.id, createdBy: alice.id, priority: 'low', status: 'todo', position: 65536.0, tags: ['frontend'] },
    { boardId: todoBoard.id, title: 'Task Two', description: 'Description 2', assigneeId: bob.id, createdBy: alice.id, priority: 'medium', status: 'todo', position: 131072.0, tags: ['backend'] },
    { boardId: todoBoard.id, title: 'Task Three', description: 'Description 3', assigneeId: null, createdBy: bob.id, priority: 'high', status: 'todo', position: 196608.0, tags: ['docs'] },
    
    // In Progress tasks
    { boardId: inProgressBoard.id, title: 'Task Four', description: 'Description 4', assigneeId: charlie.id, createdBy: bob.id, priority: 'medium', status: 'in_progress', position: 65536.0, tags: ['frontend', 'ui'] },
    { boardId: inProgressBoard.id, title: 'Task Five', description: 'Description 5', assigneeId: bob.id, createdBy: alice.id, priority: 'critical', status: 'in_progress', position: 131072.0, tags: ['backend', 'database'] },
    { boardId: inProgressBoard.id, title: 'Task Six', description: 'Description 6', assigneeId: alice.id, createdBy: charlie.id, priority: 'low', status: 'in_progress', position: 196608.0, tags: ['testing'] },

    // In Review tasks
    { boardId: inReviewBoard.id, title: 'Task Seven', description: 'Description 7', assigneeId: bob.id, createdBy: charlie.id, priority: 'medium', status: 'in_review', position: 65536.0, tags: ['backend'] },
    { boardId: inReviewBoard.id, title: 'Task Eight', description: 'Description 8', assigneeId: charlie.id, createdBy: alice.id, priority: 'high', status: 'in_review', position: 131072.0, tags: ['frontend', 'bug'] },

    // Done tasks
    { boardId: doneBoard.id, title: 'Task Nine', description: 'Description 9', assigneeId: alice.id, createdBy: alice.id, priority: 'high', status: 'done', position: 65536.0, tags: ['setup'] },
    { boardId: doneBoard.id, title: 'Task Ten', description: 'Description 10', assigneeId: charlie.id, createdBy: bob.id, priority: 'low', status: 'done', position: 131072.0, tags: ['docs'] },
  ];

  for (const t of taskData) {
    const task = await prisma.task.create({ data: t });
    // Write activity log for creation
    await prisma.activityLog.create({
      data: {
        workspaceId: workspace.id,
        projectId: project.id,
        taskId: task.id,
        actorId: t.createdBy,
        action: 'task.created',
        metadata: {
          taskTitle: task.title,
          boardId: task.boardId,
          priority: task.priority
        }
      }
    });

    // Write activity log for completion if status is done
    if (task.status === 'done') {
      // simulate completion log
      await prisma.activityLog.create({
        data: {
          workspaceId: workspace.id,
          projectId: project.id,
          taskId: task.id,
          actorId: task.assigneeId || task.createdBy,
          action: 'task.moved',
          metadata: {
            fromBoardId: todoBoard.id,
            toBoardId: doneBoard.id,
            fromStatus: 'todo',
            toStatus: 'done'
          },
          createdAt: new Date(Date.now() - 24 * 3600 * 1000) // 1 day ago to test completion analytics
        }
      });
    }
  }

  console.log('10 tasks seeded successfully');
  console.log('Seeding completed!');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
