import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { ReputationService } from './reputation.service';

@ApiTags('reputation')
@Controller('reputation')
export class ReputationController {
  constructor(private reputationService: ReputationService) {}

  @Get('leaderboard')
  @ApiOperation({ summary: 'Get top contributors leaderboard' })
  async getLeaderboard(@Query('limit') limit = 20) {
    return this.reputationService.getLeaderboard(+limit);
  }

  @Get('badges')
  @ApiOperation({ summary: 'Get all badge definitions' })
  getBadges() {
    return this.reputationService.getBadgeDefinitions();
  }

  @Get(':userId')
  @ApiOperation({ summary: 'Get user reputation' })
  async getReputation(@Param('userId') userId: string) {
    return this.reputationService.getReputation(userId);
  }
}
