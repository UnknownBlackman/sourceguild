FROM node:20-alpine AS builder

WORKDIR /app

# Copy package files
COPY package*.json ./
COPY backend/package*.json ./backend/

# Install dependencies
RUN npm ci --workspace=backend

# Copy source
COPY backend ./backend

# Generate Prisma client
RUN npm run prisma:generate --workspace=backend

# Build
RUN npm run build --workspace=backend

# Production image
FROM node:20-alpine

# Fonts for rendering Guild Pass share cards (PNG) with resvg.
RUN apk add --no-cache font-dejavu

WORKDIR /app

# Copy built assets
COPY --from=builder /app/backend/dist ./dist
COPY --from=builder /app/backend/node_modules ./node_modules
COPY --from=builder /app/backend/prisma ./prisma

# Expose port
EXPOSE 3001

# Start command
CMD ["node", "dist/main.js"]
