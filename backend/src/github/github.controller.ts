import {
  BadRequestException,
  NotFoundException,
  Param,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Post,
  RawBodyRequest,
  Req,
  Request,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request as ExpressRequest } from 'express';
import { OnboardingCheckStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { GitHubService } from './github.service';
import { GitHubWebhookService } from './github-webhook.service';
import { LinkGitHubDto } from './dto/link-github.dto';

@ApiTags('github')
@Controller('github')
export class GitHubController {
  constructor(
    private prisma: PrismaService,
    private github: GitHubService,
    private webhooks: GitHubWebhookService,
  ) {}

  @Post('webhook')
  @SkipThrottle() // GitHub delivers from a small set of IPs; deliveries are signed
  @HttpCode(200)
  @ApiExcludeEndpoint()
  async webhook(
    @Req() req: RawBodyRequest<ExpressRequest>,
    @Headers('x-github-event') event: string,
    @Headers('x-hub-signature-256') signature: string,
  ) {
    if (!this.github.verifyWebhookSignature(req.rawBody, signature)) {
      throw new UnauthorizedException('Invalid signature');
    }
    return { result: await this.webhooks.handle(event, req.body) };
  }

  @Post('link')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Link your GitHub account (OAuth code from the GitHub redirect)' })
  async link(@Body() dto: LinkGitHubDto, @Request() req: any) {
    const { id, login } = await this.github.identifyUser(dto.code);
    const owner = await this.prisma.user.findUnique({ where: { githubId: id }, select: { id: true } });
    if (owner && owner.id !== req.user.sub) {
      throw new ConflictException('That GitHub account is linked to another wallet');
    }
    const me = await this.prisma.user.findUniqueOrThrow({
      where: { id: req.user.sub },
      select: { onboardingCheckStatus: true },
    });
    return this.prisma.user.update({
      where: { id: req.user.sub },
      data: {
        githubId: id,
        githubLogin: login,
        // The one-time check of tracked repos for past PRs; ContributionSyncService picks it up.
        ...(me.onboardingCheckStatus ? {} : { onboardingCheckStatus: OnboardingCheckStatus.PENDING }),
      },
      select: { id: true, githubId: true, githubLogin: true, onboardingCheckStatus: true },
    });
  }

  @Delete('link')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Unlink your GitHub account' })
  async unlink(@Request() req: any) {
    const pending = await this.prisma.submission.count({
      where: { userId: req.user.sub, mergedAt: { not: null }, status: { in: ['PENDING', 'REJECTED'] } },
    });
    if (pending) throw new BadRequestException('You have merged submissions awaiting payout');
    return this.prisma.user.update({
      where: { id: req.user.sub },
      data: { githubId: null, githubLogin: null },
      select: { id: true, githubId: true, githubLogin: true },
    });
  }

  @Get('repositories/:id/issues')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Open issues on a connected repository, for creating a bounty from one' })
  async issues(@Param('id') id: string) {
    const repo = await this.prisma.repository.findUnique({ where: { id } });
    if (!repo?.installationId) throw new NotFoundException('Repository is not connected');
    const [issues, taken] = await Promise.all([
      this.github.listOpenIssues(repo.installationId, repo.fullName),
      this.prisma.bounty.findMany({
        where: { repositoryId: id, githubIssueNumber: { not: null }, status: { in: ['DRAFT', 'OPEN'] } },
        select: { githubIssueNumber: true },
      }),
    ]);
    const takenNumbers = new Set(taken.map((b) => b.githubIssueNumber));
    return issues.map((i) => ({
      number: i.number,
      title: i.title,
      body: i.body,
      url: i.html_url,
      labels: (i.labels ?? []).map((l) => l.name),
      hasBounty: takenNumbers.has(i.number),
    }));
  }

  @Get('repositories')
  @ApiOperation({ summary: 'Repositories with the SourceGuild GitHub App installed' })
  repositories() {
    return this.prisma.repository.findMany({
      where: { installationId: { not: null }, isActive: true },
      select: { id: true, fullName: true, url: true, language: true, organization: { select: { name: true, logo: true } } },
      orderBy: { fullName: 'asc' },
    });
  }
}
