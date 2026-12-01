-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'PR_MERGED';
ALTER TYPE "NotificationType" ADD VALUE 'PAYOUT_QUEUED';
ALTER TYPE "NotificationType" ADD VALUE 'PAYOUT_CANCELLED';

-- AlterTable
ALTER TABLE "bounties" ADD COLUMN     "autoRelease" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "repositories" ADD COLUMN     "installationId" INTEGER;

-- AlterTable
ALTER TABLE "submissions" ADD COLUMN     "mergeCommitSha" TEXT,
ADD COLUMN     "mergedAt" TIMESTAMP(3),
ADD COLUMN     "releaseAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "githubId" INTEGER,
ADD COLUMN     "githubLogin" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "users_githubId_key" ON "users"("githubId");

