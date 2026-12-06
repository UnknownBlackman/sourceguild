-- AlterEnum
ALTER TYPE "BountyStatus" ADD VALUE 'EXPIRED';

-- AlterTable
ALTER TABLE "bounties" ADD COLUMN "escrowId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "bounties_escrowId_key" ON "bounties"("escrowId");
