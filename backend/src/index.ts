import 'dotenv/config';
import * as http from 'http';
import express from 'express';
import cors from 'cors';
import { requestIdMiddleware } from './middleware/requestId';
import { metricsMiddleware } from './middleware/metricsMiddleware';
import { errorHandler } from './middleware/errorHandler';
import apiRoutes from './routes/index';
import { initWebSocketServer } from './websocket/wsServer';
import { runMigrations } from './db/migrate';
import { startBackgroundJobs } from './jobs/notificationJobs';
import { register } from './utils/metrics';
import { logger } from './utils/logger';

const app = express();
const PORT = process.env.PORT || 4000;

// Middleware (requestId MUST be first)
app.use(requestIdMiddleware);
app.use(express.json());
app.use(cors({
  origin: (process.env.CORS_ORIGINS || 'http://localhost:3000').split(','),
  credentials: true
}));
app.use(metricsMiddleware);

// Prometheus metrics endpoint (NOT under /api/v1)
app.get('/metrics', async (_req, res) => {
  res.set('Content-Type', register.contentType);
  res.end(await register.metrics());
});

// API Routes
app.use('/api/v1', apiRoutes);

// Global error handler (MUST be last)
app.use(errorHandler);

const httpServer = http.createServer(app);

// Initialize WebSocket
initWebSocketServer(httpServer);

async function start() {
  try {
    logger.info({ message: 'Running database migrations...' });
    await runMigrations();
    logger.info({ message: 'Migrations complete.' });

    startBackgroundJobs();

    httpServer.listen(PORT, () => {
      logger.info({ message: `Server running on port ${PORT}`, port: PORT, env: process.env.NODE_ENV });
    });
  } catch (err) {
    logger.error({ message: 'Failed to start server', errorMessage: String(err), stack: (err as Error).stack });
    process.exit(1);
  }
}

start();
