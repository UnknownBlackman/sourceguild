import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { LeaderboardService, LeaderboardWindow } from './leaderboard.service';

@ApiTags('leaderboard')
@Controller('leaderboard')
export class LeaderboardController {
  constructor(private leaderboard: LeaderboardService) {}

  @Get()
  @ApiOperation({ summary: 'Contributors ranked by XP' })
  @ApiQuery({ name: 'window', enum: ['all', '30d'], required: false })
  @ApiQuery({ name: 'project', required: false, description: 'Project slug' })
  @ApiQuery({ name: 'ecosystem', required: false })
  get(
    @Query('window') window?: LeaderboardWindow,
    @Query('project') project?: string,
    @Query('ecosystem') ecosystem?: string,
    @Query('page') page = 1,
    @Query('limit') limit = 50,
  ) {
    return this.leaderboard.get({ window, project, ecosystem, page: +page || 1, limit: +limit || 50 });
  }

  @Get('rank/:userId')
  @ApiOperation({ summary: "A user's rank on a board (same filters)" })
  rank(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query('window') window?: LeaderboardWindow,
    @Query('project') project?: string,
    @Query('ecosystem') ecosystem?: string,
  ) {
    return this.leaderboard.rankOf(userId, { window, project, ecosystem });
  }
}
