import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { ContributionStatus } from '@prisma/client';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AdminGuard } from '../auth/guards/admin.guard';
import { ContributionsService } from './contributions.service';

export class VoidContributionDto {
  @ApiProperty({ description: 'Why it was voided; kept in the XP ledger' })
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason: string;
}

@ApiTags('contributions')
@Controller('contributions')
export class ContributionsController {
  constructor(private contributions: ContributionsService) {}

  @Get('me/onboarding')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Progress of the one-time check of your past PRs' })
  onboarding(@Request() req: any) {
    return this.contributions.onboardingStatus(req.user.sub);
  }

  @Get('recent')
  @ApiOperation({ summary: 'Latest verified contributions (public)' })
  recent(@Query('limit') limit = 12) {
    return this.contributions.recent(+limit || 12);
  }

  @Get('user/:userId')
  @ApiOperation({ summary: "A user's verified contributions (public)" })
  forUser(@Param('userId', ParseUUIDPipe) userId: string, @Query('page') page = 1, @Query('limit') limit = 30) {
    return this.contributions.forUser(userId, +page || 1, +limit || 30);
  }
}

@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('admin/contributions')
export class AdminContributionsController {
  constructor(private contributions: ContributionsService) {}

  @Get()
  @ApiOperation({ summary: 'Search contributions (admins)' })
  @ApiQuery({ name: 'status', enum: ContributionStatus, required: false })
  list(
    @Query('search') search?: string,
    @Query('status') status?: ContributionStatus,
    @Query('page') page = 1,
    @Query('limit') limit = 50,
  ) {
    const s = status && Object.values(ContributionStatus).includes(status) ? status : undefined;
    return this.contributions.adminList({ search, status: s, page: +page || 1, limit: +limit || 50 });
  }

  @Post(':id/void')
  @ApiOperation({ summary: 'Void a contribution and reverse its XP (admins)' })
  void(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VoidContributionDto, @Request() req: any) {
    return this.contributions.void(id, dto.reason, req.user.sub);
  }

  @Post(':id/restore')
  @ApiOperation({ summary: 'Restore a voided contribution (admins)' })
  restore(@Param('id', ParseUUIDPipe) id: string, @Request() req: any) {
    return this.contributions.restore(id, req.user.sub);
  }
}
