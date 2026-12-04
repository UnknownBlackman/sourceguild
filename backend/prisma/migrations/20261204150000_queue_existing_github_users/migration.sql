-- Users who linked GitHub before onboarding checks existed never had their past PRs checked.
-- Queue them once; ContributionSyncService picks up PENDING users.
UPDATE "users"
SET "onboardingCheckStatus" = 'PENDING'
WHERE "githubId" IS NOT NULL AND "onboardingCheckStatus" IS NULL;
