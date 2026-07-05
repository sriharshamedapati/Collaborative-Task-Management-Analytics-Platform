import 'dotenv/config';
import * as http from 'http';
import express from 'express';
import cors from 'cors';
import { execSync } from 'child_process';
import prisma from './prisma';
import { connectRedis } from './redis';
import { initWebSocketServer } from './websocket';
import { startScheduler } from './jobs/scheduler';
import requestIdMiddleware from './middleware/request-id';
import errorHandlerMiddleware from './middleware/error-handler';
import {
  httpRequestsTotal,
  httpRequestDurationSeconds
} from './utils/metrics';
import router from './routes';

const PORT = parseInt(process.env.PORT || '4000', 10);
const CORS_ORIGINS = (process.env.CORS_ORIGINS || 'http://localhost:3000').split(',');

async function main() {
  // ─── Run Database Migrations ───────────────────────────────────────────────
  console.log('Running database migrations...');
  try {
    execSync('npx prisma migrate deploy', { stdio: 'inherit', cwd: process.cwd() });
    console.log('Migrations complete.');
  } catch (err) {
    console.error('Migration failed:', err);
    process.exit(1);
  }

  // ─── Connect Redis ─────────────────────────────────────────────────────────
  await connectRedis();

  // ─── Create Express App ────────────────────────────────────────────────────
  const app = express();

  // 1. Request ID middleware — MUST be first
  app.use(requestIdMiddleware);

  // 2. CORS middleware
  app.use(cors({
    origin: CORS_ORIGINS,
    credentials: true
  }));

  // 3. Body parsing
  app.use(express.json());

  // 4. HTTP Metrics middleware
  app.use((req, res, next) => {
    const start = Date.now();
    const route = req.route?.path || req.path;
    res.on('finish', () => {
      const duration = (Date.now() - start) / 1000;
      httpRequestsTotal.inc({
        method: req.method,
        route,
        status_code: res.statusCode.toString()
      });
      httpRequestDurationSeconds.observe({ method: req.method, route }, duration);
    });
    next();
  });

  // 5. Set JSON content type on all responses
  app.use((req, res, next) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    next();
  });

  // 6. API Routes
  app.use(router);

  // 7. 404 handler for unmatched API routes
  app.use((req, res) => {
    res.status(404).json({
      success: false,
      error: {
        code: 'RESOURCE_NOT_FOUND',
        message: `Route ${req.method} ${req.path} not found.`,
        details: []
      },
      requestId: req.requestId
    });
  });

  // 8. Global Error Handler — MUST be last
  app.use(errorHandlerMiddleware);

  // ─── Start HTTP Server ─────────────────────────────────────────────────────
  const server = http.createServer(app);

  // ─── WebSocket Server ──────────────────────────────────────────────────────
  initWebSocketServer(server);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`✅ Backend server running on port ${PORT}`);
    console.log(`   Health check: http://localhost:${PORT}/api/v1/health`);
    console.log(`   Metrics:      http://localhost:${PORT}/metrics`);
    console.log(`   WebSocket:    ws://localhost:${PORT}/socket`);
  });

  // ─── Background Jobs ───────────────────────────────────────────────────────
  startScheduler();

  // Graceful shutdown
  process.on('SIGTERM', async () => {
    console.log('SIGTERM received, shutting down...');
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  });
}

main().catch((err) => {
  console.error('Fatal error during startup:', err);
  process.exit(1);
});
