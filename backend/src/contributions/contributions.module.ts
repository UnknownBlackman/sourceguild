import { Module } from '@nestjs/common';
import { XpModule } from '../xp/xp.module';
import { ContributionIngestService } from './contribution-ingest.service';
import { ContributionsService } from './contributions.service';
import { AdminContributionsController, ContributionsController } from './contributions.controller';

/** Verified contributions: ingest (used by the GitHub webhook and the sync worker), reads, moderation. */
@Module({
  imports: [XpModule],
  controllers: [ContributionsController, AdminContributionsController],
  providers: [ContributionIngestService, ContributionsService],
  exports: [ContributionIngestService, ContributionsService],
})
export class ContributionsModule {}
