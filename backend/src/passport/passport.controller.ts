import { Body, Controller, Get, Header, Param, Post, Req, Request, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import type { Request as ExpressRequest, Response } from 'express';
import { IsString, Matches } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AdminGuard } from '../auth/guards/admin.guard';
import { PassportService } from './passport.service';
import { GuildPassService } from './guild-pass.service';
import { shareHtml } from './share-card';

export class ConfirmMintDto {
  @ApiProperty({ description: 'Hash of the mint transaction' })
  @IsString()
  @Matches(/^0x[0-9a-fA-F]{64}$/)
  txHash: string;
}

@ApiTags('passport')
@Controller()
export class PassportController {
  constructor(
    private passport: PassportService,
    private guildPass: GuildPassService,
    private config: ConfigService,
  ) {}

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

  @Get('passport/:handle/card.png')
  @Throttle({ default: { limit: 30, ttl: 60_000 } }) // rendering is CPU-heavy
  @ApiProduces('image/png')
  @ApiOperation({ summary: 'Share card image (1200×630 PNG)' })
  async card(@Param('handle') handle: string, @Res() res: Response) {
    const png = await this.passport.card(handle);
    res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=1800, s-maxage=1800' }).send(png);
  }

  /** Link to share on social sites: crawlers read the Open Graph tags, people are redirected to the profile. */
  @Get('share/u/:handle')
  @ApiOperation({ summary: 'Shareable profile link with a preview card' })
  async share(@Param('handle') handle: string, @Req() req: ExpressRequest, @Res() res: Response) {
    const p = await this.passport.get(handle);
    const h = encodeURIComponent(p.user.githubLogin || p.user.walletAddress);
    const api = (this.config.get<string>('PUBLIC_API_URL') || `${req.protocol}://${req.get('host')}/api`).replace(/\/$/, '');
    const app = (this.config.get<string>('FRONTEND_URL') || this.config.get<string>('CORS_ORIGIN') || 'http://localhost:3000')
      .split(',')[0]
      .trim()
      .replace(/\/$/, '');
    const who = p.user.githubLogin ? `@${p.user.githubLogin}` : p.user.name || 'A contributor';
    res
      .set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=600' })
      .send(
        shareHtml({
          title: `${who} on SourceGuild: ${p.tier.label}, ${p.xp.toLocaleString('en-US')} XP`,
          description: `${p.contributions} verified open-source contributions across ${p.projectsCount} web3 projects, anchored on-chain.`,
          image: `${api}/passport/${h}/card.png`,
          url: `${app}/u/${h}`,
        }),
      );
  }

  @Get('pass/config')
  @ApiOperation({ summary: 'Guild Pass contract, chain and sponsor pool' })
  passConfig() {
    return this.guildPass.publicConfig();
  }

  @Post('passport/me/voucher')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Signed voucher to mint your Guild Pass (you send the transaction)' })
  voucher(@Request() req: any) {
    return this.guildPass.voucherFor(req.user.sub);
  }

  @Post('passport/me/minted')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Record your pass right after the mint transaction confirms' })
  minted(@Body() dto: ConfirmMintDto, @Request() req: any) {
    return this.guildPass.confirmMint(req.user.sub, dto.txHash as `0x${string}`);
  }

  @Get('sponsors')
  @ApiOperation({ summary: 'Sponsor pool balance and donors' })
  sponsors() {
    return this.guildPass.sponsors();
  }
}

@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('admin/pass')
export class AdminPassController {
  constructor(private guildPass: GuildPassService) {}

  @Get()
  @ApiOperation({ summary: 'Guild Pass contract, syncer, pool and sync backlog (admins)' })
  overview() {
    return this.guildPass.adminOverview();
  }

  @Post('sync-now')
  @ApiOperation({ summary: 'Sync passes that are out of date now (admins)' })
  syncNow() {
    return this.guildPass.syncNow();
  }
}
