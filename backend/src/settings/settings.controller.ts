import { Body, Controller, Delete, Get, Param, Put, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AdminGuard } from '../auth/guards/admin.guard';
import { SettingsService } from './settings.service';
import { UpdateSettingDto } from './dto/update-setting.dto';

@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('admin/settings')
export class SettingsController {
  constructor(private settings: SettingsService) {}

  @Get()
  @ApiOperation({ summary: 'All platform settings with defaults and allowed ranges (admins)' })
  list() {
    return this.settings.list();
  }

  @Put(':key')
  @ApiOperation({ summary: 'Change a platform setting (admins)' })
  set(@Param('key') key: string, @Body() dto: UpdateSettingDto, @Request() req: any) {
    return this.settings.set(key, dto.value, req.user.sub);
  }

  @Delete(':key')
  @ApiOperation({ summary: 'Reset a platform setting to its default (admins)' })
  reset(@Param('key') key: string) {
    return this.settings.reset(key);
  }
}
