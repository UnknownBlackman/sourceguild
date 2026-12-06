import { Module } from '@nestjs/common';
import { GitHubModule } from '../github/github.module';
import { ProjectsService } from './projects.service';
import { AdminProjectsController, ProjectsController } from './projects.controller';

@Module({
  imports: [GitHubModule],
  controllers: [ProjectsController, AdminProjectsController],
  providers: [ProjectsService],
})
export class ProjectsModule {}
