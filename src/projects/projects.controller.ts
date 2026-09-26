import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import { AuthenticatedUser } from '../auth/jwt-payload';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { ProjectsService } from './projects.service';

@Controller('projects')
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Post(':projectId/task-generations')
  @UseGuards(JwtAuthGuard)
  async generateTaskTree(
    @Param('projectId') projectId: string,
    @Body('description') description: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.projectsService.generateTaskTree(projectId, description, user.userId);
  }
}
