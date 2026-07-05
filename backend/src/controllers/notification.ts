import { Request, Response, NextFunction } from 'express';
import prisma from '../prisma';
import { ApiError } from '../utils/errors';

export async function listNotifications(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Access token is missing or invalid.'));
    }
    const userId = req.user.sub;
    const { isRead, page = '1', limit = '20' } = req.query;

    const pageNum = parseInt(page as string, 10);
    const limitNum = Math.min(parseInt(limit as string, 10), 100);
    const offset = (pageNum - 1) * limitNum;

    const filter: any = { userId };

    if (isRead !== undefined) {
      filter.isRead = isRead === 'true';
    }

    const [notifications, total, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: filter,
        orderBy: { createdAt: 'desc' },
        skip: offset,
        take: limitNum
      }),
      prisma.notification.count({ where: filter }),
      prisma.notification.count({ where: { userId, isRead: false } })
    ]);

    const totalPages = Math.ceil(total / limitNum);

    return res.status(200).json({
      success: true,
      data: {
        notifications: notifications.map(n => ({
          id: n.id,
          type: n.type,
          title: n.title,
          body: n.body,
          link: n.link,
          isRead: n.isRead,
          createdAt: n.createdAt.toISOString()
        })),
        unreadCount,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          totalPages,
          hasNextPage: pageNum < totalPages,
          hasPrevPage: pageNum > 1
        }
      },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function markNotificationsAsRead(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Access token is missing or invalid.'));
    }
    const userId = req.user.sub;
    const { notificationIds } = req.body;

    if (!notificationIds || !Array.isArray(notificationIds)) {
      return next(new ApiError(422, 'VALIDATION_ERROR', 'Request validation failed.', [
        { field: 'notificationIds', message: 'notificationIds must be an array of UUIDs.' }
      ]));
    }

    // Update only the notifications that belong to the currently authenticated user
    const result = await prisma.notification.updateMany({
      where: {
        id: { in: notificationIds },
        userId
      },
      data: {
        isRead: true
      }
    });

    return res.status(200).json({
      success: true,
      data: {
        updatedCount: result.count
      },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function deleteNotification(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Access token is missing or invalid.'));
    }
    const { notificationId } = req.params;
    const userId = req.user.sub;

    const notification = await prisma.notification.findUnique({
      where: { id: notificationId }
    });

    if (!notification) {
      return next(new ApiError(404, 'RESOURCE_NOT_FOUND', 'Notification not found.'));
    }

    if (notification.userId !== userId) {
      return next(new ApiError(403, 'FORBIDDEN', 'You do not have permission to delete this notification.'));
    }

    await prisma.notification.delete({
      where: { id: notificationId }
    });

    return res.status(200).json({
      success: true,
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}
