import { Request, Response, NextFunction } from 'express';
import prisma from '../prisma';
import { ApiError } from '../utils/errors';

export async function createProject(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Access token is missing or invalid.'));
    }
    const { workspaceId } = req.params;
    const { name, description } = req.body;
    const userId = req.user.sub;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, username: true }
    });

    if (!user) {
      return next(new ApiError(404, 'RESOURCE_NOT_FOUND', 'User not found.'));
    }

    const project = await prisma.$transaction(async (tx) => {
      // Create project
      const proj = await tx.project.create({
        data: {
          workspaceId,
          name,
          description,
          createdBy: userId,
        }
      });

      // Automatically create the 4 boards
      const boardNames = ['To Do', 'In Progress', 'In Review', 'Done'];
      const createdBoards = [];
      for (let i = 0; i < boardNames.length; i++) {
        const board = await tx.board.create({
          data: {
            projectId: proj.id,
            name: boardNames[i],
            position: i,
          }
        });
        createdBoards.push({
          id: board.id,
          name: board.name,
          position: board.position
        });
      }

      return {
        ...proj,
        boards: createdBoards
      };
    });

    return res.status(201).json({
      success: true,
      data: {
        project: {
          id: project.id,
          workspaceId: project.workspaceId,
          name: project.name,
          description: project.description,
          createdBy: { id: user.id, username: user.username },
          boards: project.boards,
          createdAt: project.createdAt.toISOString()
        }
      },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function listProjects(req: Request, res: Response, next: NextFunction) {
  try {
    const { workspaceId } = req.params;

    const projects = await prisma.project.findMany({
      where: { workspaceId },
      include: {
        creator: {
          select: { id: true, username: true }
        }
      },
      orderBy: { createdAt: 'asc' }
    });

    const formattedProjects = projects.map(p => ({
      id: p.id,
      workspaceId: p.workspaceId,
      name: p.name,
      description: p.description,
      createdBy: p.creator ? { id: p.creator.id, username: p.creator.username } : null,
      createdAt: p.createdAt.toISOString()
    }));

    return res.status(200).json({
      success: true,
      data: { projects: formattedProjects },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function getProjectDetails(req: Request, res: Response, next: NextFunction) {
  try {
    const { projectId } = req.params;

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      include: {
        creator: {
          select: { id: true, username: true }
        },
        boards: {
          orderBy: { position: 'asc' }
        }
      }
    });

    if (!project) {
      return next(new ApiError(404, 'RESOURCE_NOT_FOUND', 'Project not found.'));
    }

    return res.status(200).json({
      success: true,
      data: {
        project: {
          id: project.id,
          workspaceId: project.workspaceId,
          name: project.name,
          description: project.description,
          createdBy: project.creator ? { id: project.creator.id, username: project.creator.username } : null,
          boards: project.boards.map(b => ({ id: b.id, name: b.name, position: b.position })),
          createdAt: project.createdAt.toISOString()
        }
      },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function updateProject(req: Request, res: Response, next: NextFunction) {
  try {
    const { projectId } = req.params;
    const { name, description } = req.body;

    const project = await prisma.project.update({
      where: { id: projectId },
      data: { name, description },
      include: {
        creator: { select: { id: true, username: true } }
      }
    });

    return res.status(200).json({
      success: true,
      data: {
        project: {
          id: project.id,
          workspaceId: project.workspaceId,
          name: project.name,
          description: project.description,
          createdBy: project.creator ? { id: project.creator.id, username: project.creator.username } : null,
          createdAt: project.createdAt.toISOString()
        }
      },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function deleteProject(req: Request, res: Response, next: NextFunction) {
  try {
    const { projectId } = req.params;

    await prisma.project.delete({
      where: { id: projectId }
    });

    return res.status(200).json({
      success: true,
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function createBoard(req: Request, res: Response, next: NextFunction) {
  try {
    const { projectId } = req.params;
    const { name, position } = req.body;

    const board = await prisma.board.create({
      data: {
        projectId,
        name,
        position: position ?? 0
      }
    });

    return res.status(201).json({
      success: true,
      data: {
        board: {
          id: board.id,
          projectId: board.projectId,
          name: board.name,
          position: board.position,
          createdAt: board.createdAt.toISOString()
        }
      },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function listBoards(req: Request, res: Response, next: NextFunction) {
  try {
    const { projectId } = req.params;

    const boards = await prisma.board.findMany({
      where: { projectId },
      orderBy: { position: 'asc' }
    });

    return res.status(200).json({
      success: true,
      data: {
        boards: boards.map(b => ({
          id: b.id,
          projectId: b.projectId,
          name: b.name,
          position: b.position,
          createdAt: b.createdAt.toISOString()
        }))
      },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function updateBoard(req: Request, res: Response, next: NextFunction) {
  try {
    const { boardId } = req.params;
    const { name, position } = req.body;

    const board = await prisma.board.update({
      where: { id: boardId },
      data: { name, position }
    });

    return res.status(200).json({
      success: true,
      data: {
        board: {
          id: board.id,
          projectId: board.projectId,
          name: board.name,
          position: board.position,
          createdAt: board.createdAt.toISOString()
        }
      },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function deleteBoard(req: Request, res: Response, next: NextFunction) {
  try {
    const { boardId } = req.params;

    await prisma.board.delete({
      where: { id: boardId }
    });

    return res.status(200).json({
      success: true,
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}
