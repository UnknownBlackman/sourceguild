import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { RepositoriesService } from './repositories.service';

@ApiTags('repositories')
@Controller('repositories')
export class RepositoriesController {
  constructor(private repositoriesService: RepositoriesService) {}

  @Get()
  @ApiOperation({ summary: 'List all repositories' })
  async findAll(
    @Query('search') search?: string,
    @Query('language') language?: string,
    @Query('page') page = 1,
    @Query('limit') limit = 20,
  ) {
    return this.repositoriesService.findAll({ search, language, page: +page, limit: +limit });
  }
}
