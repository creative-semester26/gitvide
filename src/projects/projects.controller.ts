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
  AddProjectMemberDto,
  CreateProjectDto,
  UpdateProjectDto,
  UpdateProjectMemberDto,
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

  @Get(':projectId/members')
  findMembers(
    @Param('projectId') projectId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.projectsService.findMembers(projectId, user.userId);
  }

  @Post(':projectId/members')
  addMember(
    @Param('projectId') projectId: string,
    @Body() body: AddProjectMemberDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.projectsService.addMember(projectId, body, user.userId);
  }

  @Patch(':projectId/members/:memberId')
  updateMember(
    @Param('projectId') projectId: string,
    @Param('memberId') memberId: string,
    @Body() body: UpdateProjectMemberDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.projectsService.updateMember(projectId, memberId, body, user.userId);
  }

  @Delete(':projectId/members/:memberId')
  removeMember(
    @Param('projectId') projectId: string,
    @Param('memberId') memberId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.projectsService.removeMember(projectId, memberId, user.userId);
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
