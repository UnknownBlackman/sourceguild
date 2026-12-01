# OnChain.io - Web3 Open Source Platform (Turbo Monorepo)

**Release 0**: Discovery + Manual Bounties

A decentralized platform for discovering web3 open source projects, claiming bounties, and earning crypto (USDC/USDT) for contributions.

## Project Structure

```
sourceguild/
├── frontend/                # Next.js 16 application
│   ├── app/                # Next.js App Router pages
│   ├── components/         # React components
│   ├── lib/                # Utilities & API client
│   ├── jest.config.js      # Jest configuration
│   └── package.json
├── backend/                # NestJS API
│   ├── src/
│   │   ├── auth/          # Authentication module
│   │   ├── companies/     # Companies module
│   │   ├── bounties/      # Bounties module
│   │   ├── submissions/   # Submissions module
│   │   ├── payments/      # Payments module
│   │   └── reputation/    # Reputation module
│   ├── prisma/            # Database schema
│   ├── test/              # E2E tests
│   └── package.json
├── contracts/              # Smart contracts
│   ├── BountyEscrow.sol   # Escrow contract
│   ├── test/              # Contract tests
│   └── package.json
├── package.json            # Root package (Turbo config)
└── turbo.json             # Turbo pipeline config
```

## Features

✅ GitHub OAuth + Wallet Connect (Reown AppKit)  
✅ Repository Import from GitHub  
✅ Bounty Discovery with Filters  
✅ Claim/Submit Workflow  
✅ USDC/USDT Payments via Smart Contract  
✅ Reputation System (XP & Badges)

## Installation

### Prerequisites
- Node.js 20+
- PostgreSQL 14+
- Redis 7+

### Quick Start

```bash
# Install all dependencies (monorepo)
npm install

# Setup Backend
cd backend
cp env.example .env
# Edit .env with your values
npm run prisma:generate
npm run prisma:migrate

# Setup Frontend
cd ../frontend
cp ../env.example .env.local
# Edit .env.local

# Run everything in development
cd ..
npm run dev
```

This will start:
- Frontend: http://localhost:3000
- Backend API: http://localhost:3001/api
- API Docs: http://localhost:3001/api/docs

## Development Commands

```bash
# Run all apps in development
npm run dev

# Build all apps
npm run build

# Run all tests
npm run test

# Run tests in watch mode
npm run test:watch

# Lint all code
npm run lint

# Clean all builds
npm run clean
```

## Testing

### Run All Tests
```bash
npm test
```

### Frontend Tests
```bash
cd frontend
npm test                 # Run all tests
npm run test:watch       # Watch mode
npm run test:coverage    # With coverage
```

### Backend Tests
```bash
cd backend
npm test                 # Unit tests
npm run test:e2e        # E2E/Integration tests
npm run test:cov        # With coverage
```

### Smart Contract Tests
```bash
cd contracts
npx hardhat test
npx hardhat coverage
```

## Test Coverage

### Frontend
- ✅ AppKit Provider component
- ✅ Navbar component (connected/disconnected states)
- ✅ API client (all endpoints)

### Backend
- ✅ AuthService (GitHub OAuth, wallet verification)
- ✅ CompaniesService (CRUD, filtering)
- ✅ BountiesService (create, claim, unclaim, filters)
- ✅ ReputationService (XP, levels, badges)
- ✅ Bounties API (E2E integration tests)

### Smart Contracts
- ✅ BountyEscrow (lock, release, refund)

## Environment Variables

### Backend (.env)
```
DATABASE_URL=postgresql://...
GITHUB_CLIENT_ID=your-client-id
GITHUB_CLIENT_SECRET=your-client-secret
JWT_SECRET=your-secret
BASE_RPC_URL=https://mainnet.base.org
DEPLOYER_PRIVATE_KEY=0x...
USDC_CONTRACT_ADDRESS=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913
```

### Frontend (.env.local)
```
NEXT_PUBLIC_API_URL=http://localhost:3001/api
NEXT_PUBLIC_REOWN_PROJECT_ID=your-project-id
NEXT_PUBLIC_CHAIN_ID=8453
```

## Deployment

### Build for Production
```bash
npm run build
```

This builds all workspaces in the correct order.

### Deploy Individual Apps
- **Frontend**: Deploy to Vercel/Netlify
- **Backend**: Deploy to Railway/Render/Cloud Run
- **Contracts**: Deploy to Base using Hardhat

## Tech Stack

- **Monorepo**: Turborepo
- **Frontend**: Next.js 16, React 19, Reown AppKit, TailwindCSS
- **Backend**: NestJS, Prisma, PostgreSQL, Redis
- **Blockchain**: Solidity, Hardhat, Ethers v6, Base Chain
- **Testing**: Jest, React Testing Library, Supertest

// fuser -k 3001/tcp : To kill zombie ports
## License

MIT
