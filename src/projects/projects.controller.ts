import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/jwt-payload';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import {
  CreateProjectDto,
  UpdateProjectDto,
} from './dto/project.dto';
import { ProjectsService } from './projects.service';

@Controller('projects')
@UseGuards(JwtAuthGuard)
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Post()
  create(@Body() body: CreateProjectDto, @CurrentUser() user: AuthenticatedUser) {
    return this.projectsService.create(body, user.userId);
  }

  @Get()
  findMine(@CurrentUser() user: AuthenticatedUser) {
    return this.projectsService.findMine(user.userId);
  }

  @Post(':projectId/task-generations')
  generateTaskTree(
    @Param('projectId') projectId: string,
    @Body('description') description: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.projectsService.generateTaskTree(projectId, description, user.userId);
  }

  @Get(':projectId')
  findOne(@Param('projectId') projectId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.projectsService.findOne(projectId, user.userId);
  }

  @Patch(':projectId')
  update(
    @Param('projectId') projectId: string,
    @Body() body: UpdateProjectDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.projectsService.update(projectId, body, user.userId);
  }

  @Delete(':projectId')
  remove(@Param('projectId') projectId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.projectsService.remove(projectId, user.userId);
  }
}
