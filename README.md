# TaskFlow — Real-Time Collaborative Task Management Platform

A full-stack, production-grade task management platform with real-time collaboration via WebSockets, Kanban boards, analytics, and a complete CI/CD pipeline.

## Tech Stack

- **Frontend**: React 18 + Vite + TypeScript + Tailwind CSS + shadcn/ui
- **Backend**: Node.js + Express.js + TypeScript
- **Database**: PostgreSQL 15
- **Cache/Pub-Sub**: Redis 7
- **Real-Time**: Socket.IO
- **Metrics**: Prometheus + Grafana
- **CI/CD**: GitHub Actions
- **Cloud**: AWS EKS (Kubernetes)

## Quick Start (Local)

### Prerequisites
- Docker & Docker Compose
- Node.js 20+ (for development only)

### 1. Clone & configure
```bash
git clone https://github.com/your-username/taskplatform.git
cd taskplatform
cp .env.example .env
# Edit .env with your values
```

### 2. Start with Docker Compose
```bash
cd infra
docker compose up --build -d
```

Wait ~30 seconds for all services to start, then:

| Service | URL |
|---------|-----|
| Frontend | http://localhost:3000 |
| API | http://localhost:4000/api/v1 |
| Health | http://localhost:4000/api/v1/health |
| Prometheus | http://localhost:9090 |
| Grafana | http://localhost:3001 (admin/admin) |
| Nginx (proxy) | http://localhost:80 |

### 3. Run database seed (first time only)
```bash
docker exec -it infra-backend-1 node dist/seeds/seed.js
```

### Seed Credentials
| User | Email | Password | Role |
|------|-------|----------|------|
| alice | alice@example.com | Alice@12345 | admin |
| bob | bob@example.com | Bob@12345 | manager |
| charlie | charlie@example.com | Charlie@12345 | member |

## Development

### Backend
```bash
cd backend
npm install
cp ../.env.example .env  # configure DATABASE_URL, REDIS_URL etc
npm run dev
```

### Frontend
```bash
cd frontend
npm install
npm run dev
```

### Run Tests
```bash
# Backend (requires postgres + redis running)
cd backend
npm test

# Frontend
cd frontend
npm test
```

## API Documentation

All endpoints are prefixed with `/api/v1`. See [API Reference](./docs/api.md).

### Key Endpoints
- `POST /api/v1/auth/register` — Register user
- `POST /api/v1/auth/login` — Login
- `POST /api/v1/auth/refresh` — Refresh access token
- `GET /api/v1/workspaces` — List workspaces
- `POST /api/v1/boards/:boardId/tasks` — Create task
- `PATCH /api/v1/tasks/:taskId/move` — Move task (triggers WebSocket events)
- `GET /api/v1/workspaces/:id/analytics/summary` — Analytics

## WebSocket

Connect to `ws://localhost:4000/socket` (Socket.IO protocol).

```javascript
// Authentication flow
socket.emit('message', { type: 'auth', token: accessToken });
socket.on('message', (data) => {
  if (data.type === 'auth_success') {
    socket.emit('message', { type: 'join_board', boardId: 'your-board-id' });
  }
});
```

## Cloud Deployment (Kubernetes)

```bash
# Create cluster (AWS EKS example)
eksctl create cluster --name taskplatform --nodes 2 --node-type t3.medium

# Apply Kubernetes manifests
kubectl apply -f infra/k8s/namespace.yaml
kubectl create secret generic backend-secrets --from-env-file=.env -n taskplatform
kubectl apply -f infra/k8s/ -n taskplatform

# Install cert-manager for TLS
kubectl apply -f https://github.com/cert-manager/cert-manager/releases/latest/download/cert-manager.yaml
```

## Monitoring

Import the Grafana dashboard:
1. Open Grafana at http://localhost:3001
2. Go to Dashboards → Import
3. Upload `infra/monitoring/grafana-dashboard.json`

Dashboard panels:
- Request Rate (req/min)
- P95 Response Time (ms)
- Error Rate (%)
- Active WebSocket Connections
- Tasks Created (total)

## CI/CD Pipeline

- **CI** (`ci.yml`): Runs on every PR — lint, type check, unit tests, integration tests, security scan, Docker build
- **CD** (`cd.yml`): Runs on merge to `main` — deploy staging, smoke tests, manual approval gate, deploy production, notify

## Architecture

```
Browser ←→ Nginx (port 80/443)
              ├── /api/v1/* → Backend (port 4000)
              ├── /socket   → Backend WebSocket
              ├── /metrics  → Backend Prometheus
              └── /*        → Frontend (port 3000)

Backend → PostgreSQL (port 5432)
        → Redis pub/sub (port 6379)
        → WebSocket clients (via Redis fan-out)
```
