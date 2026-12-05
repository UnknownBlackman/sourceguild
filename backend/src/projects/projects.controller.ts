import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AdminGuard } from '../auth/guards/admin.guard';
import { ProjectsService } from './projects.service';
import { BulkImportDto, ImportProjectDto, SetRepoTrackedDto, UpdateProjectDto } from './dto/project.dto';

@ApiTags('projects')
@Controller('projects')
export class ProjectsController {
  constructor(private projects: ProjectsService) {}

  @Get()
  @ApiOperation({ summary: 'Listed open-source projects' })
  list(
    @Query('search') search?: string,
    @Query('ecosystem') ecosystem?: string,
    @Query('page') page = 1,
    @Query('limit') limit = 24,
  ) {
    return this.projects.listPublic({ search, ecosystem, page: +page || 1, limit: +limit || 24 });
  }

  @Get('ecosystems')
  @ApiOperation({ summary: 'Ecosystems across listed projects, with counts' })
  ecosystems() {
    return this.projects.ecosystems();
  }

  @Get(':slug')
  @ApiOperation({ summary: 'A listed project with its repos, top contributors and recent verified PRs' })
  get(@Param('slug') slug: string) {
    return this.projects.getPublic(slug);
  }
}

@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('admin/projects')
export class AdminProjectsController {
  constructor(private projects: ProjectsService) {}

  @Get()
  @ApiOperation({ summary: 'Projects; listed=false is the import queue (admins)' })
  @ApiQuery({ name: 'listed', required: false, type: Boolean })
  list(
    @Query('listed') listed?: string,
    @Query('search') search?: string,
    @Query('page') page = 1,
    @Query('limit') limit = 50,
  ) {
    const l = listed === 'true' ? true : listed === 'false' ? false : undefined;
    return this.projects.adminList({ listed: l, search, page: +page || 1, limit: +limit || 50 });
  }

  @Post()
  @ApiOperation({ summary: 'Import a project from a GitHub org/user or repo (admins)' })
  import(@Body() dto: ImportProjectDto, @Request() req: any) {
    return this.projects.import(dto, req.user.sub);
  }

  @Post('bulk')
  @ApiOperation({ summary: 'Import many projects, one GitHub org/user or repo per line (admins)' })
  bulk(@Body() dto: BulkImportDto, @Request() req: any) {
    const { lines, ...opts } = dto;
    return this.projects.bulkImport(lines, opts, req.user.sub);
  }

  @Get(':id')
  @ApiOperation({ summary: 'A project with all its repos and sync status (admins)' })
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.projects.adminGet(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'List/unlist, set tier, ecosystems and details (admins)' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateProjectDto) {
    return this.projects.update(id, dto);
  }

  @Patch(':id/repos/:repoId')
  @ApiOperation({ summary: 'Track or untrack a repo (admins)' })
  setTracked(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('repoId', ParseUUIDPipe) repoId: string,
    @Body() dto: SetRepoTrackedDto,
  ) {
    return this.projects.setRepoTracked(id, repoId, dto.tracked);
  }

  @Post(':id/refresh')
  @ApiOperation({ summary: 'Re-read the project from GitHub and add new repos (admins)' })
  refresh(@Param('id', ParseUUIDPipe) id: string, @Request() req: any) {
    return this.projects.refresh(id, req.user.sub);
  }

  @Post(':id/resync')
  @ApiOperation({ summary: 'Clear sync errors so repos are retried (admins)' })
  resync(@Param('id', ParseUUIDPipe) id: string) {
    return this.projects.resync(id);
  }
}
