import { Module } from '@nestjs/common';
import { SubmissionsModule } from '../submissions/submissions.module';
import { GitHubController } from './github.controller';
import { GitHubService } from './github.service';
import { GitHubWebhookService } from './github-webhook.service';
import { AutoReleaseService } from './auto-release.service';

@Module({
  imports: [SubmissionsModule],
  controllers: [GitHubController],
  providers: [GitHubService, GitHubWebhookService, AutoReleaseService],
  exports: [GitHubService, AutoReleaseService],
})
export class GitHubModule {}
