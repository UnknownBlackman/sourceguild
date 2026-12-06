# Build from the repository root (npm workspaces install into the root node_modules):
#   docker build -f backend/Dockerfile -t sourceguild-api .

# Matches .nvmrc
ARG NODE_VERSION=26.14.0

FROM node:${NODE_VERSION}-alpine AS builder
WORKDIR /app

# Workspace manifests first, so dependency installs are cached.
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --workspace=backend --include-workspace-root=false

COPY backend ./backend
RUN npm run prisma:generate --workspace=backend \
 && npm run build --workspace=backend

# ─────────────────────────────────────────────────────────────

FROM node:${NODE_VERSION}-alpine
# font-dejavu: share cards (resvg). openssl: Prisma's query engine on Alpine.
RUN apk add --no-cache font-dejavu openssl

WORKDIR /app
ENV NODE_ENV=production

# Root node_modules holds every backend dependency, the generated Prisma client and the
# Prisma CLI (for migrations).
COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/backend/package.json ./backend/
COPY --from=builder /app/backend/dist ./backend/dist
COPY --from=builder /app/backend/prisma ./backend/prisma

WORKDIR /app/backend
RUN mkdir -p uploads && chown node:node uploads
USER node

EXPOSE 3001

# Apply pending migrations, then start. Set RUN_MIGRATIONS=false to manage migrations separately.
CMD ["sh", "-c", "if [ \"$RUN_MIGRATIONS\" != \"false\" ]; then npx prisma migrate deploy; fi && exec node dist/main.js"]
