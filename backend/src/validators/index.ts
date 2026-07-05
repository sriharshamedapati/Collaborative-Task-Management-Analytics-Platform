import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { ApiError } from '../utils/errors';

// Generic validation middleware
export const validateBody = (schema: z.ZodType<any, any, any>) => (req: Request, res: Response, next: NextFunction) => {
  const result = schema.safeParse(req.body);
  if (!result.success) {
    const details = result.error.errors.map((e) => ({
      field: e.path.join('.'),
      message: e.message
    }));
    return next(new ApiError(422, 'VALIDATION_ERROR', 'Request validation failed.', details));
  }
  req.body = result.data;
  next();
};

// Workspace validations
export const createWorkspaceSchema = z.object({
  name: z.string({ required_error: 'Workspace name is required' })
    .min(2, 'Name must be at least 2 characters')
    .max(100, 'Name cannot exceed 100 characters'),
  slug: z.string({ required_error: 'Workspace slug is required' })
    .min(2, 'Slug must be at least 2 characters')
    .max(50, 'Slug cannot exceed 50 characters')
    .regex(/^[a-z0-9-]+$/, 'Slug must only contain lowercase letters, numbers, and hyphens')
});

export const inviteMemberSchema = z.object({
  email: z.string({ required_error: 'Email is required' }).email('Invalid email format'),
  role: z.enum(['admin', 'manager', 'member', 'guest'], {
    errorMap: () => ({ message: "Role must be one of 'admin', 'manager', 'member', or 'guest'" })
  })
});

export const updateMemberRoleSchema = z.object({
  role: z.enum(['admin', 'manager', 'member', 'guest'], {
    errorMap: () => ({ message: "Role must be one of 'admin', 'manager', 'member', or 'guest'" })
  })
});

// Project validations
export const projectSchema = z.object({
  name: z.string({ required_error: 'Project name is required' }).min(1, 'Name cannot be empty').max(255),
  description: z.string().max(5000).nullable().optional()
});

// Board validations
export const boardSchema = z.object({
  name: z.string({ required_error: 'Board name is required' }).min(1, 'Name cannot be empty').max(255),
  position: z.number().int().optional()
});

// Task validations
export const taskSchema = z.object({
  title: z.string({ required_error: 'Task title is required' }).min(1, 'Title cannot be empty').max(500),
  description: z.string().max(5000).nullable().optional(),
  assigneeId: z.string().uuid('Invalid assignee ID format').nullable().optional(),
  priority: z.enum(['critical', 'high', 'medium', 'low']).default('medium').optional(),
  dueDate: z.string().datetime({ message: 'Due date must be a valid ISO 8601 date string' })
    .refine((val) => new Date(val) > new Date(), {
      message: 'Due date must be in the future'
    })
    .nullable()
    .optional(),
  tags: z.array(z.string().min(1).max(50)).max(10, 'Cannot exceed 10 tags').default([]).optional()
});

export const moveTaskSchema = z.object({
  boardId: z.string({ required_error: 'Target boardId is required' }).uuid('Invalid boardId format'),
  position: z.number({ required_error: 'Position is required' })
});

// Comment validations
export const commentSchema = z.object({
  content: z.string({ required_error: 'Comment content is required' }).min(1, 'Comment cannot be empty'),
  parentId: z.string().uuid('Invalid parent comment ID format').nullable().optional()
});
