import { Request, Response, NextFunction } from 'express';
import prisma from '../prisma';
import { ApiError } from '../utils/errors';

export async function getWorkspaceIdForRequest(req: Request): Promise<string | null> {
  if (req.params.workspaceId) {
    return req.params.workspaceId;
  }
  if (req.params.projectId) {
    const project = await prisma.project.findUnique({
      where: { id: req.params.projectId },
      select: { workspaceId: true }
    });
    return project?.workspaceId || null;
  }
  if (req.params.boardId) {
    const board = await prisma.board.findUnique({
      where: { id: req.params.boardId },
      include: { project: { select: { workspaceId: true } } }
    });
    return board?.project?.workspaceId || null;
  }
  if (req.params.taskId) {
    const task = await prisma.task.findUnique({
      where: { id: req.params.taskId },
      include: { board: { include: { project: { select: { workspaceId: true } } } } }
    });
    return task?.board?.project?.workspaceId || null;
  }
  if (req.params.commentId) {
    const comment = await prisma.comment.findUnique({
      where: { id: req.params.commentId },
      include: { task: { include: { board: { include: { project: { select: { workspaceId: true } } } } } } }
    });
    return comment?.task?.board?.project?.workspaceId || null;
  }
  return null;
}

export function checkWorkspaceRole(allowedRoles: ('admin' | 'manager' | 'member' | 'guest')[]) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.user) {
        return next(new ApiError(401, 'UNAUTHORIZED', 'Access token is missing or invalid.'));
      }
      const userId = req.user.sub;
      const workspaceId = await getWorkspaceIdForRequest(req);
      if (!workspaceId) {
        return next(new ApiError(404, 'RESOURCE_NOT_FOUND', 'Resource not found in workspace.'));
      }

      const membership = await prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId,
            userId
          }
        }
      });

      if (!membership) {
        return next(new ApiError(403, 'FORBIDDEN', 'You do not have access to this workspace.'));
      }

      const role = membership.role as any;
      if (!allowedRoles.includes(role)) {
        return next(new ApiError(403, 'FORBIDDEN', 'Insufficient permissions for this action.'));
      }

      req.workspaceRole = role;
      next();
    } catch (error) {
      next(error);
    }
  };
}
