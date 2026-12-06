-- CreateEnum
CREATE TYPE "OnboardingCheckStatus" AS ENUM ('PENDING', 'RUNNING', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "ContributionKind" AS ENUM ('CODE', 'DOCS', 'TESTS');

-- CreateEnum
CREATE TYPE "ContributionStatus" AS ENUM ('VALID', 'VOIDED');

-- CreateEnum
CREATE TYPE "ContributionSource" AS ENUM ('WEBHOOK', 'POLL', 'ONBOARDING_CHECK', 'REPO_LISTED_CHECK');

-- CreateEnum
CREATE TYPE "XpSource" AS ENUM ('CONTRIBUTION', 'BOUNTY', 'MANUAL', 'MIGRATION');

-- CreateEnum
CREATE TYPE "BatchStatus" AS ENUM ('PENDING', 'ANCHORED', 'FAILED');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "onboardingCheckAt" TIMESTAMP(3),
ADD COLUMN     "onboardingCheckStatus" "OnboardingCheckStatus";

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "chains" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "ecosystems" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "featured" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "listed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "onboardedById" TEXT,
ADD COLUMN     "soloMaintainer" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "tier" INTEGER NOT NULL DEFAULT 2;

-- AlterTable
ALTER TABLE "repositories" ADD COLUMN     "defaultBranch" TEXT,
ADD COLUMN     "lastSyncError" TEXT,
ADD COLUMN     "listedCheckAt" TIMESTAMP(3),
ADD COLUMN     "syncCursor" TIMESTAMP(3),
ADD COLUMN     "tracked" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "reputation" ADD COLUMN     "contributions" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "projectsCount" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "contributions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "githubPrId" BIGINT NOT NULL,
    "prNumber" INTEGER NOT NULL,
    "prUrl" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "authorGithubId" INTEGER NOT NULL,
    "mergedById" INTEGER,
    "mergedAt" TIMESTAMP(3) NOT NULL,
    "mergeCommitSha" TEXT NOT NULL,
    "additions" INTEGER NOT NULL DEFAULT 0,
    "deletions" INTEGER NOT NULL DEFAULT 0,
    "kind" "ContributionKind" NOT NULL DEFAULT 'CODE',
    "xp" INTEGER NOT NULL,
    "status" "ContributionStatus" NOT NULL DEFAULT 'VALID',
    "voidReason" TEXT,
    "source" "ContributionSource" NOT NULL,
    "leafHash" TEXT,
    "proofBatchId" TEXT,
    "bountyId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contributions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "xp_events" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "source" "XpSource" NOT NULL,
    "amount" INTEGER NOT NULL,
    "contributionId" TEXT,
    "bountyId" TEXT,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "xp_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "proof_batches" (
    "id" TEXT NOT NULL,
    "merkleRoot" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "chainId" INTEGER NOT NULL,
    "txHash" TEXT,
    "status" "BatchStatus" NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "proof_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guild_passes" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "chainId" INTEGER NOT NULL,
    "tokenId" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "onchainXp" INTEGER NOT NULL DEFAULT 0,
    "onchainTier" INTEGER NOT NULL DEFAULT 0,
    "lastSyncTx" TEXT,
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guild_passes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sponsor_donations" (
    "id" TEXT NOT NULL,
    "chainId" INTEGER NOT NULL,
    "txHash" TEXT NOT NULL,
    "logIndex" INTEGER NOT NULL,
    "donor" TEXT NOT NULL,
    "amountWei" DECIMAL(78,0) NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sponsor_donations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_settings_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "contributions_githubPrId_key" ON "contributions"("githubPrId");

-- CreateIndex
CREATE UNIQUE INDEX "contributions_leafHash_key" ON "contributions"("leafHash");

-- CreateIndex
CREATE INDEX "contributions_userId_idx" ON "contributions"("userId");

-- CreateIndex
CREATE INDEX "contributions_repositoryId_idx" ON "contributions"("repositoryId");

-- CreateIndex
CREATE INDEX "contributions_mergedAt_idx" ON "contributions"("mergedAt");

-- CreateIndex
CREATE INDEX "contributions_proofBatchId_idx" ON "contributions"("proofBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "xp_events_contributionId_key" ON "xp_events"("contributionId");

-- CreateIndex
CREATE UNIQUE INDEX "xp_events_bountyId_key" ON "xp_events"("bountyId");

-- CreateIndex
CREATE INDEX "xp_events_userId_createdAt_idx" ON "xp_events"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "xp_events_createdAt_idx" ON "xp_events"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "proof_batches_merkleRoot_key" ON "proof_batches"("merkleRoot");

-- CreateIndex
CREATE UNIQUE INDEX "guild_passes_userId_key" ON "guild_passes"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "guild_passes_chainId_tokenId_key" ON "guild_passes"("chainId", "tokenId");

-- CreateIndex
CREATE UNIQUE INDEX "sponsor_donations_chainId_txHash_logIndex_key" ON "sponsor_donations"("chainId", "txHash", "logIndex");

-- AddForeignKey
ALTER TABLE "contributions" ADD CONSTRAINT "contributions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contributions" ADD CONSTRAINT "contributions_repositoryId_fkey" FOREIGN KEY ("repositoryId") REFERENCES "repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contributions" ADD CONSTRAINT "contributions_proofBatchId_fkey" FOREIGN KEY ("proofBatchId") REFERENCES "proof_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contributions" ADD CONSTRAINT "contributions_bountyId_fkey" FOREIGN KEY ("bountyId") REFERENCES "bounties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "xp_events" ADD CONSTRAINT "xp_events_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "xp_events" ADD CONSTRAINT "xp_events_contributionId_fkey" FOREIGN KEY ("contributionId") REFERENCES "contributions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "xp_events" ADD CONSTRAINT "xp_events_bountyId_fkey" FOREIGN KEY ("bountyId") REFERENCES "bounties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guild_passes" ADD CONSTRAINT "guild_passes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sponsor_donations" ADD CONSTRAINT "sponsor_donations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Data: carry each user's existing XP into the ledger as one MIGRATION event, so the
-- Reputation cache (now the sum of xp_events) keeps its current value.
INSERT INTO "xp_events" ("id", "userId", "source", "amount", "note", "createdAt")
SELECT gen_random_uuid()::text, "userId", 'MIGRATION', "points", 'Balance before the XP ledger', "updatedAt"
FROM "reputation"
WHERE "points" <> 0;
