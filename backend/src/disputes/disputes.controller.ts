import { Body, Controller, Get, Param, Patch, Post, Query, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { DisputeStatus } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AdminGuard } from '../auth/guards/admin.guard';
import { DisputesService } from './disputes.service';
import { CreateDisputeDto } from './dto/create-dispute.dto';
import { DismissDisputeDto } from './dto/dismiss-dispute.dto';

@ApiTags('disputes')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('disputes')
export class DisputesController {
  constructor(private disputes: DisputesService) {}

  @Post()
  @ApiOperation({ summary: 'Request arbitration for your submission' })
  create(@Body() dto: CreateDisputeDto, @Request() req: any) {
    return this.disputes.create(req.user.sub, dto.submissionId, dto.reason);
  }

  @Get('mine')
  @ApiOperation({ summary: 'Disputes you opened' })
  findMine(@Request() req: any) {
    return this.disputes.findMine(req.user.sub);
  }

  @Get()
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Arbiter queue (admins), sorted by on-chain deadline' })
  @ApiQuery({ name: 'status', enum: DisputeStatus, required: false })
  findForAdmin(@Query('status') status?: DisputeStatus) {
    return this.disputes.findForAdmin(status);
  }

  @Patch(':id/dismiss')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Decline a requested dispute (admins)' })
  dismiss(@Param('id') id: string, @Body() dto: DismissDisputeDto) {
    return this.disputes.dismiss(id, dto.resolution);
  }
}
