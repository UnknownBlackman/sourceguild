import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AdminGuard } from '../auth/guards/admin.guard';
import { XpService } from './xp.service';
import { AdjustXpDto } from './dto/adjust-xp.dto';

@ApiTags('xp')
@Controller('xp')
export class XpController {
  constructor(private xp: XpService) {}

  @Get(':userId/events')
  @ApiOperation({ summary: "A user's XP history (public)" })
  events(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query('page') page = 1,
    @Query('limit') limit = 50,
  ) {
    return this.xp.events(userId, +page || 1, +limit || 50);
  }

  @Post('adjust')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiOperation({ summary: 'Add or remove XP with a reason (admins)' })
  adjust(@Body() dto: AdjustXpDto, @Request() req: any) {
    return this.xp.adjust(dto.userId, dto.amount, dto.note, req.user.sub);
  }

  @Post(':userId/recompute')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiOperation({ summary: "Rebuild a user's cached XP from the ledger (admins)" })
  recompute(@Param('userId', ParseUUIDPipe) userId: string) {
    return this.xp.refresh(userId);
  }
}
