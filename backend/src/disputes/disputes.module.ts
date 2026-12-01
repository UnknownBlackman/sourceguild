import { Module } from '@nestjs/common';
import { DisputesController } from './disputes.controller';
import { DisputesService } from './disputes.service';
import { AdminGuard } from '../auth/guards/admin.guard';

@Module({
  controllers: [DisputesController],
  providers: [DisputesService, AdminGuard],
})
export class DisputesModule {}
