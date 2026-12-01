import { Module } from '@nestjs/common';
import { SubmissionsModule } from '../submissions/submissions.module';
import { GitHubModule } from '../github/github.module';
import { EscrowEventHandler } from './escrow-event.handler';
import { EscrowSyncService } from './escrow-sync.service';

@Module({
  imports: [SubmissionsModule, GitHubModule],
  providers: [EscrowEventHandler, EscrowSyncService],
  exports: [EscrowSyncService],
})
export class EscrowSyncModule {}
