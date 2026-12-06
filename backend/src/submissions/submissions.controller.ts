import { Controller, Get, Post, Body, Param, Query, UseGuards, Request } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { SubmissionsService } from './submissions.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CreateSubmissionDto } from './dto/create-submission.dto';
import { RejectSubmissionDto } from './dto/reject-submission.dto';
import { ApproveSubmissionDto } from './dto/approve-submission.dto';

@ApiTags('submissions')
@Controller('submissions')
export class SubmissionsController {
  constructor(private submissionsService: SubmissionsService) {}

  @Get()
  @ApiOperation({ summary: 'Get submissions for a bounty' })
  async findByBounty(@Query('bountyId') bountyId: string) {
    return this.submissionsService.findByBounty(bountyId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get submission by ID' })
  async findOne(@Param('id') id: string) {
    return this.submissionsService.findOne(id);
  }

  @Post()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Submit work for a bounty' })
  async create(@Request() req: any, @Body() dto: CreateSubmissionDto) {
    return this.submissionsService.create(req.user.sub, dto);
  }

  @Post(':id/approve')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Approve a submission (bounty creator only)' })
  async approve(@Param('id') id: string, @Body() dto: ApproveSubmissionDto, @Request() req: any) {
    return this.submissionsService.approve(id, req.user.sub, dto.releaseTxHash);
  }

  @Post(':id/reject')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Reject a submission (bounty creator only)' })
  async reject(@Param('id') id: string, @Body() dto: RejectSubmissionDto, @Request() req: any) {
    return this.submissionsService.reject(id, req.user.sub, dto.reason);
  }

  @Post(':id/withdraw')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Withdraw a pending submission' })
  async withdraw(@Param('id') id: string, @Request() req: any) {
    return this.submissionsService.withdraw(id, req.user.sub);
  }
}
