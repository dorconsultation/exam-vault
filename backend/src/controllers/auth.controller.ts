import { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../index';
import { logger } from '../utils/logger';
import { AuthRequest } from '../middleware/auth';

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().min(2),
  walletAddress: z.string().optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
});

export class AuthController {
  async register(req: Request, res: Response) {
    try {
      const validated = registerSchema.parse(req.body);

      const existing = await prisma.user.findUnique({
        where: { email: validated.email },
      });

      if (existing) {
        return res.status(409).json({ error: 'Email already registered' });
      }

      const passwordHash = await bcrypt.hash(validated.password, 12);

      const user = await prisma.user.create({
        data: {
          email: validated.email,
          passwordHash,
          name: validated.name,
          role: 'OPERATOR',
          walletAddress: validated.walletAddress,
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          walletAddress: true,
          createdAt: true,
        },
      });

      logger.info(`User registered: ${validated.email}`);

      res.status(201).json({
        message: 'User registered successfully',
        user,
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      logger.error('Registration error:', error);
      res.status(500).json({ error: 'Failed to register user' });
    }
  }

  async login(req: Request, res: Response) {
    try {
      const validated = loginSchema.parse(req.body);

      const user = await prisma.user.findUnique({
        where: { email: validated.email },
      });

      if (!user || !user.isActive) {
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      const validPassword = await bcrypt.compare(
        validated.password,
        user.passwordHash
      );

      if (!validPassword) {
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      // Update last login
      await prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      });

      const token = jwt.sign(
        { id: user.id, email: user.email, role: user.role },
        process.env.JWT_SECRET!,
        { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
      );

      const refreshToken = jwt.sign(
        { id: user.id },
        process.env.JWT_REFRESH_SECRET!,
        { expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d' }
      );

      logger.info(`User logged in: ${validated.email}`);

      res.json({
        message: 'Login successful',
        token,
        refreshToken,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          walletAddress: user.walletAddress,
        },
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      logger.error('Login error:', error);
      res.status(500).json({ error: 'Failed to login' });
    }
  }

  async refreshToken(req: Request, res: Response) {
    try {
      const { refreshToken } = req.body;

      if (!refreshToken) {
        return res.status(400).json({ error: 'Refresh token required' });
      }

      const decoded = jwt.verify(
        refreshToken,
        process.env.JWT_REFRESH_SECRET!
      ) as { id: string };

      const user = await prisma.user.findUnique({
        where: { id: decoded.id },
      });

      if (!user || !user.isActive) {
        return res.status(401).json({ error: 'Invalid refresh token' });
      }

      const token = jwt.sign(
        { id: user.id, email: user.email, role: user.role },
        process.env.JWT_SECRET!,
        { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
      );

      res.json({ token });
    } catch (error) {
      logger.error('Token refresh error:', error);
      res.status(401).json({ error: 'Invalid refresh token' });
    }
  }

  async provisionUser(req: AuthRequest, res: Response) {
    const provisionSchema = z.object({
      email: z.string().email(),
      password: z.string().min(8),
      name: z.string().min(2),
      role: z.enum(['ADMIN', 'AUTHORITY', 'AUDITOR', 'OPERATOR']),
      walletAddress: z.string().optional(),
    });

    try {
      const validated = provisionSchema.parse(req.body);

      const existing = await prisma.user.findUnique({
        where: { email: validated.email },
      });

      if (existing) {
        return res.status(409).json({ error: 'Email already registered' });
      }

      const passwordHash = await bcrypt.hash(validated.password, 12);

      const user = await prisma.user.create({
        data: {
          email: validated.email,
          passwordHash,
          name: validated.name,
          role: validated.role,
          walletAddress: validated.walletAddress,
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          walletAddress: true,
          createdAt: true,
        },
      });

      logger.info(`User provisioned: ${validated.email} as ${validated.role} by ${req.user!.email}`);

      res.status(201).json({
        message: 'User provisioned successfully',
        user,
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      logger.error('Provision user error:', error);
      res.status(500).json({ error: 'Failed to provision user' });
    }
  }
}
