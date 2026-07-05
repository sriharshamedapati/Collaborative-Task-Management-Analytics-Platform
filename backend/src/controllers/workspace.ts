import { Request, Response, NextFunction } from 'express';
import prisma from '../prisma';
import { ApiError } from '../utils/errors';
import { notificationsSentTotal } from '../utils/metrics';

export async function createWorkspace(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Access token is missing or invalid.'));
    }
    const { name, slug } = req.body;
    const ownerId = req.user.sub;

    // Check if slug is unique
    const existingSlug = await prisma.workspace.findUnique({
      where: { slug }
    });
    if (existingSlug) {
      return next(new ApiError(409, 'CONFLICT', 'Workspace slug already exists.'));
    }

    const user = await prisma.user.findUnique({ where: { id: ownerId } });
    if (!user) {
      return next(new ApiError(404, 'RESOURCE_NOT_FOUND', 'Owner user not found.'));
    }

    // Execute in transaction: Create workspace, create admin membership, log activity
    const workspace = await prisma.$transaction(async (tx) => {
      const ws = await tx.workspace.create({
        data: {
          name,
          slug,
          ownerId,
        }
      });

      await tx.workspaceMember.create({
        data: {
          workspaceId: ws.id,
          userId: ownerId,
          role: 'admin',
        }
      });

      await tx.activityLog.create({
        data: {
          workspaceId: ws.id,
          actorId: ownerId,
          action: 'member.invited',
          metadata: {
            email: user.email,
            role: 'admin'
          }
        }
      });

      return ws;
    });

    return res.status(201).json({
      success: true,
      data: {
        workspace: {
          id: workspace.id,
          name: workspace.name,
          slug: workspace.slug,
          ownerId: workspace.ownerId,
          memberCount: 1,
          createdAt: workspace.createdAt.toISOString()
        }
      },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function listWorkspaces(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Access token is missing or invalid.'));
    }
    const userId = req.user.sub;

    const memberships = await prisma.workspaceMember.findMany({
      where: { userId },
      include: {
        workspace: {
          include: {
            _count: {
              select: { members: true }
            }
          }
        }
      }
    });

    const workspaces = memberships.map(m => ({
      id: m.workspace.id,
      name: m.workspace.name,
      slug: m.workspace.slug,
      ownerId: m.workspace.ownerId,
      role: m.role,
      memberCount: m.workspace._count.members,
      createdAt: m.workspace.createdAt.toISOString()
    }));

    return res.status(200).json({
      success: true,
      data: { workspaces },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function getWorkspaceDetails(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Access token is missing or invalid.'));
    }
    const { workspaceId } = req.params;
    const userId = req.user.sub;

    const membership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId
        }
      },
      include: {
        workspace: {
          include: {
            _count: {
              select: { members: true }
            }
          }
        }
      }
    });

    if (!membership) {
      return next(new ApiError(403, 'FORBIDDEN', 'You do not have access to this workspace.'));
    }

    const ws = membership.workspace;

    return res.status(200).json({
      success: true,
      data: {
        workspace: {
          id: ws.id,
          name: ws.name,
          slug: ws.slug,
          ownerId: ws.ownerId,
          memberCount: ws._count.members,
          createdAt: ws.createdAt.toISOString()
        }
      },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function deleteWorkspace(req: Request, res: Response, next: NextFunction) {
  try {
    const { workspaceId } = req.params;

    // Workspace deletion
    await prisma.workspace.delete({
      where: { id: workspaceId }
    });

    return res.status(200).json({
      success: true,
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function addWorkspaceMember(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Access token is missing or invalid.'));
    }
    const { workspaceId } = req.params;
    const { email, role } = req.body;
    const actorId = req.user.sub;

    const invitedUser = await prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } }
    });

    if (!invitedUser) {
      return next(new ApiError(404, 'RESOURCE_NOT_FOUND', 'User not found.'));
    }

    const existingMember = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: invitedUser.id
        }
      }
    });

    if (existingMember) {
      return next(new ApiError(409, 'CONFLICT', 'User is already a member of this workspace.'));
    }

    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId }
    });

    if (!workspace) {
      return next(new ApiError(404, 'RESOURCE_NOT_FOUND', 'Workspace not found.'));
    }

    const member = await prisma.$transaction(async (tx) => {
      const m = await tx.workspaceMember.create({
        data: {
          workspaceId,
          userId: invitedUser.id,
          role
        },
        include: {
          user: true
        }
      });

      // Notify the user
      await tx.notification.create({
        data: {
          userId: invitedUser.id,
          type: 'member_invited',
          title: 'You have been invited to a workspace',
          body: `You were invited to workspace "${workspace.name}"`,
          link: `/workspaces/${workspace.slug}`
        }
      });
      notificationsSentTotal.inc({ type: 'member_invited' });

      // Log activity
      await tx.activityLog.create({
        data: {
          workspaceId,
          actorId,
          action: 'member.invited',
          metadata: {
            userId: invitedUser.id,
            email: invitedUser.email,
            role
          }
        }
      });

      return m;
    });

    return res.status(200).json({
      success: true,
      data: {
        member: {
          userId: member.userId,
          email: member.user.email,
          username: member.user.username,
          role: member.role,
          joinedAt: member.joinedAt.toISOString()
        }
      },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function listWorkspaceMembers(req: Request, res: Response, next: NextFunction) {
  try {
    const { workspaceId } = req.params;

    const members = await prisma.workspaceMember.findMany({
      where: { workspaceId },
      include: {
        user: true
      }
    });

    const formattedMembers = members.map(m => ({
      userId: m.userId,
      email: m.user.email,
      username: m.user.username,
      fullName: m.user.fullName,
      avatarUrl: m.user.avatarUrl,
      role: m.role,
      joinedAt: m.joinedAt.toISOString()
    }));

    return res.status(200).json({
      success: true,
      data: { members: formattedMembers },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function updateWorkspaceMemberRole(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Access token is missing or invalid.'));
    }
    const { workspaceId, userId } = req.params;
    const { role } = req.body;
    const actorId = req.user.sub;

    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId }
    });

    if (!workspace) {
      return next(new ApiError(404, 'RESOURCE_NOT_FOUND', 'Workspace not found.'));
    }

    if (workspace.ownerId === userId) {
      return next(new ApiError(403, 'FORBIDDEN', 'Cannot modify the role of the workspace owner.'));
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
      return next(new ApiError(404, 'RESOURCE_NOT_FOUND', 'Workspace member not found.'));
    }

    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.workspaceMember.update({
        where: { id: membership.id },
        data: { role },
        include: { user: true }
      });

      await tx.activityLog.create({
        data: {
          workspaceId,
          actorId,
          action: 'member.role_changed',
          metadata: {
            userId,
            oldRole: membership.role,
            newRole: role
          }
        }
      });

      return u;
    });

    return res.status(200).json({
      success: true,
      data: {
        member: {
          userId: updated.userId,
          email: updated.user.email,
          username: updated.user.username,
          role: updated.role,
          joinedAt: updated.joinedAt.toISOString()
        }
      },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function removeWorkspaceMember(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Access token is missing or invalid.'));
    }
    const { workspaceId, userId } = req.params;
    const actorId = req.user.sub;

    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId }
    });

    if (!workspace) {
      return next(new ApiError(404, 'RESOURCE_NOT_FOUND', 'Workspace not found.'));
    }

    if (workspace.ownerId === userId) {
      return next(new ApiError(403, 'FORBIDDEN', 'Cannot remove the workspace owner.'));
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
      return next(new ApiError(404, 'RESOURCE_NOT_FOUND', 'Workspace member not found.'));
    }

    await prisma.$transaction(async (tx) => {
      await tx.workspaceMember.delete({
        where: { id: membership.id }
      });

      await tx.activityLog.create({
        data: {
          workspaceId,
          actorId,
          action: 'member.removed',
          metadata: {
            userId
          }
        }
      });
    });

    return res.status(200).json({
      success: true,
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}
