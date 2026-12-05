import { Module } from '@nestjs/common';
import { SubmissionsModule } from '../submissions/submissions.module';
import { ContributionsModule } from '../contributions/contributions.module';
import { GitHubController } from './github.controller';
import { GitHubService } from './github.service';
import { GitHubWebhookService } from './github-webhook.service';
import { AutoReleaseService } from './auto-release.service';
import { IssueBountyService } from './issue-bounty.service';

@Module({
  imports: [SubmissionsModule, ContributionsModule],
  controllers: [GitHubController],
  providers: [GitHubService, GitHubWebhookService, AutoReleaseService, IssueBountyService],
  exports: [GitHubService, AutoReleaseService, IssueBountyService],
})
export class GitHubModule {}
