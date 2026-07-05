import { Request, Response, NextFunction } from 'express';
import prisma from '../prisma';
import { ApiError } from '../utils/errors';
import { publishBoardEvent } from '../utils/ws-helper';
import { notificationsSentTotal } from '../utils/metrics';

export async function addComment(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Access token is missing or invalid.'));
    }
    const { taskId } = req.params;
    const { content, parentId } = req.body;
    const authorId = req.user.sub;

    const task = await prisma.task.findUnique({
      where: { id: taskId },
      include: {
        board: {
          include: {
            project: {
              include: {
                workspace: true
              }
            }
          }
        }
      }
    });

    if (!task) {
      return next(new ApiError(404, 'RESOURCE_NOT_FOUND', 'Task not found.'));
    }

    const workspaceId = task.board.project.workspaceId;

    // Parse mentions: /@([a-zA-Z0-9_]+)/g
    const mentionsMatches = [...content.matchAll(/@([a-zA-Z0-9_]+)/g)];
    const mentionedUsernames = Array.from(new Set(mentionsMatches.map(m => m[1])));

    const comment = await prisma.$transaction(async (tx) => {
      const author = await tx.user.findUnique({ where: { id: authorId } });
      const authorUsername = author?.username || 'someone';

      // Create Comment
      const c = await tx.comment.create({
        data: {
          taskId,
          authorId,
          content,
          parentId: parentId || null
        },
        include: {
          author: {
            select: { id: true, username: true, avatarUrl: true }
          }
        }
      });

      // Write activity log
      await tx.activityLog.create({
        data: {
          workspaceId,
          projectId: task.board.projectId,
          taskId,
          actorId: authorId,
          action: 'comment.added',
          metadata: {
            commentId: c.id
          }
        }
      });

      // Process mentions
      const validMentions: string[] = [];
      for (const username of mentionedUsernames) {
        // Find if user exists and is a member of the workspace
        const user = await tx.user.findUnique({
          where: { username }
        });

        if (user) {
          const membership = await tx.workspaceMember.findUnique({
            where: {
              workspaceId_userId: {
                workspaceId,
                userId: user.id
              }
            }
          });

          if (membership && user.id !== authorId) {
            validMentions.push(username);
            // Create notification for mentioned user
            await tx.notification.create({
              data: {
                userId: user.id,
                type: 'mentioned',
                title: 'You were mentioned in a comment',
                body: `${authorUsername} mentioned you on task: "${task.title}"`,
                link: `/workspaces/${task.board.project.workspace.slug}/projects/${task.board.projectId}/boards/${task.boardId}`
              }
            });
            notificationsSentTotal.inc({ type: 'mentioned' });
          }
        }
      }

      return {
        ...c,
        mentions: validMentions
      };
    });

    // Publish WebSocket event
    await publishBoardEvent(task.boardId, {
      type: 'comment:added',
      taskId,
      comment: {
        id: comment.id,
        taskId: comment.taskId,
        content: comment.content,
        author: comment.author,
        parentId: comment.parentId,
        mentions: comment.mentions,
        createdAt: comment.createdAt.toISOString()
      }
    });

    return res.status(201).json({
      success: true,
      data: {
        comment: {
          id: comment.id,
          taskId: comment.taskId,
          content: comment.content,
          author: comment.author,
          parentId: comment.parentId,
          mentions: comment.mentions,
          createdAt: comment.createdAt.toISOString()
        }
      },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function listComments(req: Request, res: Response, next: NextFunction) {
  try {
    const { taskId } = req.params;

    const comments = await prisma.comment.findMany({
      where: { taskId },
      include: {
        author: {
          select: { id: true, username: true, avatarUrl: true }
        }
      },
      orderBy: { createdAt: 'asc' }
    });

    const formattedComments = comments.map(c => ({
      id: c.id,
      taskId: c.taskId,
      content: c.content,
      author: c.author,
      parentId: c.parentId,
      createdAt: c.createdAt.toISOString()
    }));

    return res.status(200).json({
      success: true,
      data: { comments: formattedComments },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function editComment(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Access token is missing or invalid.'));
    }
    const { commentId } = req.params;
    const { content } = req.body;
    const userId = req.user.sub;

    const comment = await prisma.comment.findUnique({
      where: { id: commentId },
      include: {
        task: {
          include: {
            board: true
          }
        }
      }
    });

    if (!comment) {
      return next(new ApiError(404, 'RESOURCE_NOT_FOUND', 'Comment not found.'));
    }

    if (comment.authorId !== userId) {
      return next(new ApiError(403, 'FORBIDDEN', 'You do not have permission to edit this comment.'));
    }

    const updatedComment = await prisma.$transaction(async (tx) => {
      const updated = await tx.comment.update({
        where: { id: commentId },
        data: {
          content,
          updatedAt: new Date()
        },
        include: {
          author: { select: { id: true, username: true, avatarUrl: true } }
        }
      });

      // Write activity log
      await tx.activityLog.create({
        data: {
          workspaceId: comment.task.board.project.workspaceId,
          projectId: comment.task.board.projectId,
          taskId: comment.taskId,
          actorId: userId,
          action: 'comment.edited',
          metadata: {
            commentId
          }
        }
      });

      return updated;
    });

    // Publish WebSocket event
    await publishBoardEvent(comment.task.boardId, {
      type: 'comment:edited',
      commentId,
      comment: {
        id: updatedComment.id,
        taskId: updatedComment.taskId,
        content: updatedComment.content,
        author: updatedComment.author,
        parentId: updatedComment.parentId,
        createdAt: updatedComment.createdAt.toISOString()
      }
    });

    return res.status(200).json({
      success: true,
      data: {
        comment: {
          id: updatedComment.id,
          taskId: updatedComment.taskId,
          content: updatedComment.content,
          author: updatedComment.author,
          parentId: updatedComment.parentId,
          createdAt: updatedComment.createdAt.toISOString()
        }
      },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function deleteComment(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Access token is missing or invalid.'));
    }
    const { commentId } = req.params;
    const userId = req.user.sub;

    const comment = await prisma.comment.findUnique({
      where: { id: commentId },
      include: {
        task: {
          include: {
            board: true
          }
        }
      }
    });

    if (!comment) {
      return next(new ApiError(404, 'RESOURCE_NOT_FOUND', 'Comment not found.'));
    }

    // Role verification: comment author or workspace admin/manager can delete
    let hasDeletePermission = comment.authorId === userId;
    if (!hasDeletePermission && req.workspaceRole) {
      hasDeletePermission = ['admin', 'manager'].includes(req.workspaceRole);
    }

    if (!hasDeletePermission) {
      return next(new ApiError(403, 'FORBIDDEN', 'You do not have permission to delete this comment.'));
    }

    await prisma.$transaction(async (tx) => {
      await tx.comment.delete({
        where: { id: commentId }
      });

      // Write activity log
      await tx.activityLog.create({
        data: {
          workspaceId: comment.task.board.project.workspaceId,
          projectId: comment.task.board.projectId,
          taskId: comment.taskId,
          actorId: userId,
          action: 'comment.deleted',
          metadata: {
            commentId
          }
        }
      });
    });

    // Publish WebSocket event
    await publishBoardEvent(comment.task.boardId, {
      type: 'comment:deleted',
      commentId
    });

    return res.status(200).json({
      success: true,
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}
