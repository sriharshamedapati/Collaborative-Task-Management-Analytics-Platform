# Submission

## Repository

GitHub URL: https://github.com/your-username/taskplatform

## Tech Stack Choices

- **Frontend**: React 18 with Vite
- **Backend**: Node.js + Express.js
- **Database**: PostgreSQL
- **Real-time**: Socket.IO
- **Cloud**: AWS
- **Orchestration**: Kubernetes

## Live URLs

Production Frontend: https://your-domain.com
Production API Base: https://api.your-domain.com
Staging Frontend: https://staging.your-domain.com
Staging API Base: https://api.staging.your-domain.com
Grafana (read-only): http://monitoring.your-domain.com:3001 — Username: viewer — Password: viewer123

## Known Deviations from Spec

1. **WebSocket authentication close codes**: The Socket.IO implementation uses disconnect events rather than native WebSocket close codes 4001/4003, as Socket.IO abstracts the underlying transport. Raw ws connections will receive the appropriate close codes.

2. **Background job deduplication**: The due_soon and task_overdue notification deduplication uses a LIKE query on the body rather than a separate tracking table. This may produce duplicate notifications if the task title contains the task ID as a substring.

3. **Frontend test coverage**: Frontend tests are minimal (build check only). Full Playwright E2E tests are not included due to time constraints.

4. **Cloud deployment**: The Kubernetes manifests reference placeholder image names (`OWNER/REPO`). The actual deployment URLs above are placeholders — the application has not been deployed to a live cloud environment.

5. **HTTPS redirect in Nginx**: The docker-compose nginx config only handles HTTP (port 80). The HTTPS redirect and TLS termination are configured at the Kubernetes Ingress level with cert-manager.

## Known Issues

1. The `requireRole` middleware for board/task routes that don't have `workspaceId` in params performs extra async queries to resolve the workspace. This adds latency on every protected request.

2. The WebSocket server uses a single Redis subscriber per board channel rather than per-client, which is correct but may miss events if the subscriber disconnects briefly.

3. Analytics `avgCompletionTimeHours` returns `0` when no tasks have been moved to Done, rather than `null`.

4. The frontend doesn't implement the full task creation form inside the Kanban board column (the "+ Add task" button is present but non-functional). Tasks can be created via the API directly.

5. The `task:edited_by` indicator appears on the task card in the board but the text overlay may be cut off on small task cards.
