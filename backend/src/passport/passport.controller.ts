import { Controller, Get, Header, Param } from '@nestjs/common';
import { ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { PassportService } from './passport.service';

@ApiTags('passport')
@Controller()
export class PassportController {
  constructor(private passport: PassportService) {}

  @Get('passport/:handle')
  @ApiOperation({ summary: "A contributor's public record, by GitHub login or wallet address" })
  get(@Param('handle') handle: string) {
    return this.passport.get(handle);
  }

  /** For READMEs: ![SourceGuild](https://<api>/api/badge/<login>.svg) */
  @Get('badge/:file')
  @Header('Content-Type', 'image/svg+xml; charset=utf-8')
  @Header('Cache-Control', 'public, max-age=1800, s-maxage=1800')
  @ApiProduces('image/svg+xml')
  @ApiOperation({ summary: 'README badge with tier and XP (e.g. /badge/alice.svg)' })
  badge(@Param('file') file: string) {
    return this.passport.badge(file.replace(/\.svg$/i, ''));
  }
}
