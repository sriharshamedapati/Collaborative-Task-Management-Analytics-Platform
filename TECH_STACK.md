# Tech Stack Choices

## Frontend: React 18 with Vite
React 18 with Vite provides fast hot module replacement and an excellent developer experience. Combined with TypeScript strict mode and Tailwind CSS, it enables rapid UI development with type safety. We use shadcn/ui for accessible, customizable components.

## Backend: Node.js + Express.js
Express.js is a minimal, flexible Node.js framework that gives full control over middleware ordering. It integrates seamlessly with Socket.IO for WebSocket support and has excellent ecosystem support for JWT, bcrypt, and PostgreSQL clients.

## Database: PostgreSQL 15
PostgreSQL offers robust JSONB support needed for activity_logs metadata, excellent full-text search for task filtering, and reliable ACID compliance. Using Prisma as the ORM for type-safe database access and migration management.

## Cache & Pub/Sub: Redis 7
Redis is mandatory for this project. Used for rate limiting (login attempts), WebSocket pub/sub (board events), and session/presence management with TTL keys.

## Real-Time: Socket.IO
Socket.IO provides automatic fallback, room management, and built-in reconnection handling. The room abstraction maps directly to our board-based subscription model.

## Cloud: AWS
AWS ECS with Fargate for containerized deployment, RDS PostgreSQL for managed database, ElastiCache for Redis, and ACM for SSL certificates.

## Orchestration: Kubernetes (AWS EKS)
Kubernetes provides declarative deployments, horizontal pod autoscaling, and rolling updates with zero downtime.

## CI/CD: GitHub Actions
GitHub Actions integrates natively with GitHub repositories, supports environment protection rules for manual approval gates, and has excellent Docker/GHCR integration.

## Metrics: Prometheus + Grafana
prom-client for Node.js metrics instrumentation. Prometheus scrapes the /metrics endpoint every 15 seconds. Grafana provides dashboards with alerting rules.

## Logging: Winston (JSON structured logs)
Winston configured with JSON formatter outputs one JSON object per line, compatible with log aggregation systems. Log level controlled via LOG_LEVEL environment variable.

## Refresh Token Storage: localStorage
Refresh tokens stored in localStorage for simplicity. Access tokens stored in memory only (React state via Zustand store). On page refresh, the app calls /api/v1/auth/refresh automatically before rendering protected routes.
