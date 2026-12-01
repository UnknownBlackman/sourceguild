-- Repairs databases created from migrations alone. Two earlier migrations
-- (20251229181949_simplify_bounty_status, 20251229192005_add_withdrawn_status) were
-- committed empty; their changes were applied to dev databases out of band.
-- Every statement is conditional, so this is a no-op where those changes already exist.

-- SubmissionStatus.WITHDRAWN
ALTER TYPE "SubmissionStatus" ADD VALUE IF NOT EXISTS 'WITHDRAWN';

-- bounties.creatorId
ALTER TABLE "bounties" ADD COLUMN IF NOT EXISTS "creatorId" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bounties_creatorId_fkey') THEN
    ALTER TABLE "bounties" ADD CONSTRAINT "bounties_creatorId_fkey"
      FOREIGN KEY ("creatorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- BountyStatus: drop the retired CLAIMED / IN_REVIEW values (claimed or in-review bounties are OPEN)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'BountyStatus' AND e.enumlabel IN ('CLAIMED', 'IN_REVIEW')
  ) THEN
    CREATE TYPE "BountyStatus_new" AS ENUM ('OPEN', 'COMPLETED', 'CANCELLED', 'EXPIRED');
    ALTER TABLE "bounties" ALTER COLUMN "status" DROP DEFAULT;
    ALTER TABLE "bounties" ALTER COLUMN "status" TYPE "BountyStatus_new" USING (
      CASE "status"::text WHEN 'CLAIMED' THEN 'OPEN' WHEN 'IN_REVIEW' THEN 'OPEN' ELSE "status"::text END
    )::"BountyStatus_new";
    ALTER TYPE "BountyStatus" RENAME TO "BountyStatus_old";
    ALTER TYPE "BountyStatus_new" RENAME TO "BountyStatus";
    DROP TYPE "BountyStatus_old";
    ALTER TABLE "bounties" ALTER COLUMN "status" SET DEFAULT 'OPEN';
  END IF;
END $$;
