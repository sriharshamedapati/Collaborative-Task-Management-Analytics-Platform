# Tech Stack Selection

We declare the following technology choices and reasoning for the Real-Time Collaborative Task Management & Analytics Platform:

## 1. Frontend: Option A - React 18+ with Vite
- **Rationale**: React with Vite provides an extremely fast development environment with Hot Module Replacement (HMR) and a highly modular component structure. It enables us to build a dynamic, high-fidelity UI using Tailwind CSS and Headless UI / custom components that look modern and premium.
- **Strict TypeScript**: We configure typescript with `"strict": true` in `tsconfig.json` to ensure code quality and type safety.

## 2. Backend: Option A - Node.js + Express.js
- **Rationale**: Express.js is a lightweight and flexible web application framework that allows us to build RESTful APIs quickly and integrate seamlessly with Node.js WebSockets (`ws`) and Prisma ORM. Its middleware architecture makes it straightforward to add authentication, rate limiting, Request IDs, and global error handling.

## 3. Database & Caching: PostgreSQL 15+ & Redis 7
- **Rationale**: PostgreSQL is the primary relational database, chosen for its strong ACID compliance, robust indexing capabilities, and clean handling of foreign key constraints (like `ON DELETE CASCADE`). Redis is utilized for caching, rate limiting authentication attempts, and as a message broker (Pub/Sub) for distributing WebSocket updates across cluster instances.
- **ORM**: Prisma ORM is chosen for Node.js due to its type-safe database access, auto-generated TypeScript clients, and straightforward SQL schema migration support.

## 4. Real-Time Layer: Option B - Native ws library
- **Rationale**: The native Node.js `ws` library is a high-performance, lightweight WebSocket implementation. It avoids the overhead of Socket.IO and allows us to adhere precisely to the custom WebSocket event type schema defined in the instructions.

## 5. DevOps & Monitoring: Docker Compose + GitHub Actions + Prometheus + Grafana + Nginx
- **Rationale**: Docker Compose orchestrates the environment locally, separating PostgreSQL, Redis, backend, frontend, Nginx, Prometheus, and Grafana into isolated services. Nginx acts as a reverse proxy routing requests securely. Prometheus scrapes HTTP metrics and connection counts, which Grafana visualizes in real-time.
