import { Module } from '@nestjs/common';
import { ProofsService } from './proofs.service';
import { RegistryClientService } from './registry-client.service';
import { AdminProofsController, ProofsController } from './proofs.controller';

/** On-chain proofs of contributions: batching, anchoring in ContributionRegistry, proof lookup. */
@Module({
  controllers: [ProofsController, AdminProofsController],
  providers: [ProofsService, RegistryClientService],
  exports: [ProofsService],
})
export class ProofsModule {}
