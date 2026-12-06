import { Controller, Get, Query, UseGuards, Request } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { StatsService } from './stats.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

@ApiTags('stats')
@Controller('stats')
export class StatsController {
  constructor(private statsService: StatsService) {}

  @Get('overview')
  @ApiOperation({ summary: 'Public platform totals: projects, verified contributions, contributors' })
  async getOverview() {
    return this.statsService.getOverview();
  }

  @Get('dashboard')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get dashboard summary for authenticated user' })
  async getDashboard(@Request() req: any) {
    return this.statsService.getDashboardSummary(req.user.sub);
  }

  // review: Should confirm if I only want 7 months viewable here
  @Get('earnings-history')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get earnings history by month' })
  async getEarningsHistory(
    @Request() req: any,
    @Query('months') months = 7,
  ) {
    return this.statsService.getEarningsHistory(req.user.sub, +months);
  }

  @Get('active-bounties')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get active bounties for authenticated user' })
  async getActiveBounties(@Request() req: any) {
    return this.statsService.getActiveBounties(req.user.sub);
  }
}
