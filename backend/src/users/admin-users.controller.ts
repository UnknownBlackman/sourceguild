import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AdminGuard } from '../auth/guards/admin.guard';
import { AdminUsersService } from './admin-users.service';

export class VoidAllDto {
  @ApiProperty({ description: 'Why; kept in the XP ledger for each voided contribution' })
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason: string;
}

@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('admin/users')
export class AdminUsersController {
  constructor(private users: AdminUsersService) {}

  @Get()
  @ApiOperation({ summary: 'Search contributors (admins)' })
  search(@Query('search') search?: string, @Query('page') page = 1, @Query('limit') limit = 50) {
    return this.users.search(search, +page || 1, +limit || 50);
  }

  @Post(':id/recheck')
  @ApiOperation({ summary: "Re-run the one-time check of a user's past PRs (admins)" })
  recheck(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.recheck(id);
  }

  @Post(':id/void-contributions')
  @ApiOperation({ summary: "Void all of a user's contributions and reverse their XP (admins)" })
  voidAll(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VoidAllDto, @Request() req: any) {
    return this.users.voidAll(id, dto.reason, req.user.sub);
  }
}
