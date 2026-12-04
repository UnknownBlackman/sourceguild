import { Module } from '@nestjs/common';
import { AdminPassController, PassportController } from './passport.controller';
import { PassportService } from './passport.service';
import { GuildPassService } from './guild-pass.service';
import { PassChainService } from './pass-chain.service';

/** Public contributor records, badges and share cards; the Guild Pass NFT and sponsor pool. */
@Module({
  controllers: [PassportController, AdminPassController],
  providers: [PassportService, GuildPassService, PassChainService],
  exports: [PassportService],
})
export class PassportModule {}
