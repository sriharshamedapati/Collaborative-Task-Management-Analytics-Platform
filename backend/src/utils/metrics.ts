import * as client from 'prom-client';

const register = new client.Registry();
client.collectDefaultMetrics({ register });

export const httpRequestsTotal = new client.Counter({
  name: 'http_requests_total',
  help: 'Total number of HTTP requests',
  labelNames: ['method', 'route', 'status_code'],
  registers: [register]
});

export const httpRequestDurationSeconds = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request latency in seconds',
  labelNames: ['method', 'route'],
  buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 2, 5],
  registers: [register]
});

export const activeWebsocketConnections = new client.Gauge({
  name: 'active_websocket_connections',
  help: 'Current number of active WebSocket connections',
  registers: [register]
});

export const tasksCreatedTotal = new client.Counter({
  name: 'tasks_created_total',
  help: 'Total tasks created',
  labelNames: ['workspace_id'],
  registers: [register]
});

export const tasksCompletedTotal = new client.Counter({
  name: 'tasks_completed_total',
  help: 'Total tasks completed',
  labelNames: ['workspace_id'],
  registers: [register]
});

export const dbQueryDurationSeconds = new client.Histogram({
  name: 'db_query_duration_seconds',
  help: 'Database query duration in seconds',
  labelNames: ['operation'],
  buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1],
  registers: [register]
});

export const notificationsSentTotal = new client.Counter({
  name: 'notifications_sent_total',
  help: 'Total notifications sent',
  labelNames: ['type'],
  registers: [register]
});

export { register };
