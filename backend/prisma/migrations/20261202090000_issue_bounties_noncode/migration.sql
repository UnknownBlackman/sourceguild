-- CreateEnum
CREATE TYPE "BountyKind" AS ENUM ('CODE', 'DOCS', 'DESIGN', 'CONTENT', 'AUDIT', 'OTHER');

-- AlterEnum
ALTER TYPE "BountyStatus" ADD VALUE 'DRAFT';

-- AlterTable
ALTER TABLE "bounties" ADD COLUMN     "durationDays" INTEGER,
ADD COLUMN     "githubIssueNumber" INTEGER,
ADD COLUMN     "kind" "BountyKind" NOT NULL DEFAULT 'CODE';

-- AlterTable
ALTER TABLE "submissions" ADD COLUMN     "deliverableUrl" TEXT;

