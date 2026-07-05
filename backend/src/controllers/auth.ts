import { Request, Response, NextFunction } from 'express';
import * as bcrypt from 'bcrypt';
import * as jwt from 'jsonwebtoken';
import * as crypto from 'crypto';
import prisma from '../prisma';
import { ApiError } from '../utils/errors';

const JWT_SECRET = process.env.JWT_SECRET || 'change-me-in-production-min-32-chars-long-secret';
const JWT_EXPIRES_IN = parseInt(process.env.JWT_EXPIRES_IN || '900', 10); // in seconds
const REFRESH_TOKEN_EXPIRES_IN = parseInt(process.env.REFRESH_TOKEN_EXPIRES_IN || '604800', 10); // in seconds

// Helper to generate access token
function generateAccessToken(userId: string, email: string): string {
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + JWT_EXPIRES_IN;
  return jwt.sign(
    { sub: userId, email, iat, exp },
    JWT_SECRET
  );
}

// Helper to create and store refresh token
async function generateRefreshToken(userId: string): Promise<string> {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_EXPIRES_IN * 1000);

  await prisma.refreshToken.create({
    data: {
      token,
      userId,
      expiresAt,
    },
  });

  return token;
}

export async function register(req: Request, res: Response, next: NextFunction) {
  const { email, username, password } = req.body;

  try {
    // Case-insensitive uniqueness check for email
    const existingEmail = await prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } }
    });
    if (existingEmail) {
      return next(new ApiError(409, 'EMAIL_ALREADY_EXISTS', 'An account with this email address already exists.'));
    }

    // Case-insensitive uniqueness check for username
    const existingUsername = await prisma.user.findFirst({
      where: { username: { equals: username, mode: 'insensitive' } }
    });
    if (existingUsername) {
      return next(new ApiError(409, 'USERNAME_ALREADY_EXISTS', 'This username is already taken.'));
    }

    // Hash password with bcrypt
    const hashedPassword = await bcrypt.hash(password, 12);

    const user = await prisma.user.create({
      data: {
        email,
        username,
        passwordHash: hashedPassword,
        isVerified: false,
      },
    });

    const accessToken = generateAccessToken(user.id, user.email);
    const refreshToken = await generateRefreshToken(user.id);

    return res.status(201).json({
      success: true,
      data: {
        user: {
          id: user.id,
          email: user.email,
          username: user.username,
          fullName: user.fullName,
          avatarUrl: user.avatarUrl,
          isVerified: user.isVerified,
          createdAt: user.createdAt.toISOString(),
        },
        tokens: {
          accessToken,
          refreshToken,
          expiresIn: JWT_EXPIRES_IN,
        },
      },
      requestId: req.requestId,
    });
  } catch (error) {
    next(error);
  }
}

export async function login(req: Request, res: Response, next: NextFunction) {
  const { email, password } = req.body;

  try {
    const user = await prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
    });

    // Timing-attack prevention: compare dummy hash if user not found
    if (!user) {
      await bcrypt.compare(password, '$2b$12$DummyHashToPreventTimingAttackDummyHashToPreventTiming');
      return next(new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.'));
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return next(new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.'));
    }

    const accessToken = generateAccessToken(user.id, user.email);
    const refreshToken = await generateRefreshToken(user.id);

    return res.status(200).json({
      success: true,
      data: {
        user: {
          id: user.id,
          email: user.email,
          username: user.username,
          fullName: user.fullName,
          avatarUrl: user.avatarUrl,
        },
        tokens: {
          accessToken,
          refreshToken,
          expiresIn: JWT_EXPIRES_IN,
        },
      },
      requestId: req.requestId,
    });
  } catch (error) {
    next(error);
  }
}

export async function logout(req: Request, res: Response, next: NextFunction) {
  const { refreshToken } = req.body;

  try {
    if (refreshToken) {
      await prisma.refreshToken.updateMany({
        where: { token: refreshToken },
        data: { isRevoked: true },
      });
    }

    return res.status(200).json({
      success: true,
      requestId: req.requestId,
    });
  } catch (error) {
    next(error);
  }
}

export async function refresh(req: Request, res: Response, next: NextFunction) {
  const { refreshToken } = req.body;

  if (!refreshToken) {
    return next(new ApiError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is required.'));
  }

  try {
    const storedToken = await prisma.refreshToken.findUnique({
      where: { token: refreshToken },
      include: { user: true },
    });

    if (!storedToken || storedToken.isRevoked || storedToken.expiresAt < new Date()) {
      return next(new ApiError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or has expired. Please log in again.'));
    }

    // Token rotation: Revoke current, create new
    await prisma.refreshToken.update({
      where: { id: storedToken.id },
      data: { isRevoked: true },
    });

    const newAccessToken = generateAccessToken(storedToken.userId, storedToken.user.email);
    const newRefreshToken = await generateRefreshToken(storedToken.userId);

    return res.status(200).json({
      success: true,
      data: {
        tokens: {
          accessToken: newAccessToken,
          refreshToken: newRefreshToken,
          expiresIn: JWT_EXPIRES_IN,
        },
      },
      requestId: req.requestId,
    });
  } catch (error) {
    next(error);
  }
}

export async function getMe(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Access token is missing or invalid.'));
    }

    const user = await prisma.user.findUnique({
      where: { id: req.user.sub },
    });

    if (!user) {
      return next(new ApiError(404, 'RESOURCE_NOT_FOUND', 'User profile not found.'));
    }

    return res.status(200).json({
      success: true,
      data: {
        user: {
          id: user.id,
          email: user.email,
          username: user.username,
          fullName: user.fullName,
          avatarUrl: user.avatarUrl,
          isVerified: user.isVerified,
          createdAt: user.createdAt.toISOString(),
        },
      },
      requestId: req.requestId,
    });
  } catch (error) {
    next(error);
  }
}

export async function updateMe(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Access token is missing or invalid.'));
    }

    const { fullName, avatarUrl, password } = req.body;
    const updateData: any = {};

    if (fullName !== undefined) updateData.fullName = fullName;
    if (avatarUrl !== undefined) updateData.avatarUrl = avatarUrl;
    if (password !== undefined) {
      updateData.passwordHash = await bcrypt.hash(password, 12);
    }

    const updatedUser = await prisma.user.update({
      where: { id: req.user.sub },
      data: updateData,
    });

    return res.status(200).json({
      success: true,
      data: {
        user: {
          id: updatedUser.id,
          email: updatedUser.email,
          username: updatedUser.username,
          fullName: updatedUser.fullName,
          avatarUrl: updatedUser.avatarUrl,
          isVerified: updatedUser.isVerified,
          createdAt: updatedUser.createdAt.toISOString(),
        },
      },
      requestId: req.requestId,
    });
  } catch (error) {
    next(error);
  }
}
