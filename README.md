# Bounty Platform - Monorepo

Web3 bounty marketplace connecting contributors and companies for verified, paid work.

## Project Structure

```
├── apps/
│   ├── web/              # Next.js frontend (React)
│   └── api/              # NestJS backend
├── packages/
│   └── shared/           # Shared TypeScript types & constants
└── .github/workflows/    # CI/CD pipelines
```

## Quick Start

### Prerequisites
- Node.js 18+
- npm 10+
- PostgreSQL 14+
- Redis 6+

### Installation

1. **Clone the repository:**
   ```bash
   git clone <repo-url>
   cd opensource-web3
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Setup environment files:**
   ```bash
   cp apps/api/.env.example apps/api/.env.local
   cp apps/web/.env.example apps/web/.env.local
   ```

4. **Fill in required environment variables** (see [Environment Setup](#environment-setup) below)

### Running Locally

Start all apps in development mode:
```bash
npm run dev
```

This will concurrently start:
- Frontend: http://localhost:3000
- Backend: http://localhost:3001

### Building

```bash
npm run build
```

## Environment Setup

### Backend (`apps/api/.env.local`)
Required variables:
- `DB_*` - PostgreSQL credentials
- `REDIS_URL` - Redis connection
- `JWT_SECRET` - JWT signing secret
- `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` - OAuth configuration
- `STRIPE_*` - Stripe API keys

See `apps/api/.env.example` for full list.

### Frontend (`apps/web/.env.local`)
Required variables:
- `NEXT_PUBLIC_API_URL` - Backend API URL
- `NEXT_PUBLIC_GITHUB_CLIENT_ID` - GitHub OAuth app ID

See `apps/web/.env.example` for full list.

## Development

### Code Style
- ESLint for linting
- Prettier for formatting
- TypeScript strict mode

### Running Tests
```bash
npm run test
```

### Linting
```bash
npm run lint
```

### Formatting
```bash
npm run format
```

## Architecture

- **Frontend**: Next.js 14 with React, TailwindCSS, React Query
- **Backend**: NestJS with TypeORM, PostgreSQL
- **Database**: PostgreSQL with TypeORM migrations
- **Cache**: Redis for sessions/caching
- **Auth**: JWT + GitHub OAuth
- **Payments**: Stripe integration
- **Monorepo**: Turbo for task orchestration

## Documentation

- [API Documentation](./docs/API.md) - OpenAPI/Swagger docs
- [Database Schema](./docs/DATABASE.md) - PostgreSQL schema
- [Contributing](./CONTRIBUTING.md) - Contribution guidelines

## Timeline

- **Session 1**: Project setup, auth scaffolding (current)
- **Session 2**: GitHub integration, bounty creation
- **Session 3**: Claims, payouts, reputation system
- **Session 4**: Integration & polish
- **Session 5**: E2E testing & security
- **Session 6**: Deployment & beta launch

See [RELEASE-0-SPRINT-BREAKDOWN.md](./RELEASE-0-SPRINT-BREAKDOWN.md) for detailed breakdown.

## License

MIT (to be confirmed)
