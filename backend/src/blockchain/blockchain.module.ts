import { Global, Module } from '@nestjs/common';
import { BlockchainService } from './blockchain.service';
import { ReleaseAgentService } from './release-agent.service';

@Global()
@Module({
  providers: [BlockchainService, ReleaseAgentService],
  exports: [BlockchainService, ReleaseAgentService],
})
export class BlockchainModule {}
