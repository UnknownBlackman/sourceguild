import { Module } from '@nestjs/common';
import { GitHubModule } from '../github/github.module';
import { ContributionsModule } from './contributions.module';
import { ContributionSyncService } from './contribution-sync.service';

/** Separate from ContributionsModule because it needs GitHubModule, which itself needs ContributionsModule. */
@Module({
  imports: [GitHubModule, ContributionsModule],
  providers: [ContributionSyncService],
  exports: [ContributionSyncService],
})
export class ContributionSyncModule {}
