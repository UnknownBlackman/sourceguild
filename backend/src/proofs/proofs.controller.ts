import { Controller, Get, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AdminGuard } from '../auth/guards/admin.guard';
import { ProofsService } from './proofs.service';

@ApiTags('proofs')
@Controller('proofs')
export class ProofsController {
  constructor(private proofs: ProofsService) {}

  @Get('contribution/:id')
  @Throttle({ default: { limit: 60, ttl: 60_000 } }) // may rebuild a batch's Merkle tree
  @ApiOperation({ summary: "A contribution's Merkle proof, root and anchoring transaction" })
  proof(@Param('id', ParseUUIDPipe) id: string) {
    return this.proofs.proofFor(id);
  }
}

@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('admin/proofs')
export class AdminProofsController {
  constructor(private proofs: ProofsService) {}

  @Get()
  @ApiOperation({ summary: 'Recorder, schedule and recent batches (admins)' })
  overview() {
    return this.proofs.adminOverview();
  }

  @Post('anchor-now')
  @ApiOperation({ summary: 'Batch and anchor waiting contributions now (admins)' })
  anchorNow() {
    return this.proofs.anchorNow();
  }

  @Post(':id/retry')
  @ApiOperation({ summary: 'Retry a failed batch (admins)' })
  retry(@Param('id', ParseUUIDPipe) id: string) {
    return this.proofs.retry(id);
  }
}
