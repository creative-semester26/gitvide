import { Body, Controller, Delete, Get, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/jwt-payload';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { CreateTaskGithubLinkDto } from './dto/task-github-link.dto';
import { GithubLinkService } from './github-link.service';

/**
 * Task ↔ GitHub Issue/PR 매핑 API. 경로는 프론트 3주차 명세(목 API)를 따른다.
 * 등록은 Task 기준, 프로젝트 전체 조회·해제는 프로젝트 기준 경로를 쓴다.
 */
@Controller()
@UseGuards(JwtAuthGuard)
export class GithubLinkController {
  constructor(private readonly githubLinkService: GithubLinkService) {}

  @Post('tasks/:taskId/github-links')
  create(
    @Param('taskId') taskId: string,
    @Body() body: CreateTaskGithubLinkDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.githubLinkService.linkTask(taskId, body, user.userId);
  }

  @Get('tasks/:taskId/github-links')
  listByTask(@Param('taskId') taskId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.githubLinkService.listTaskLinks(taskId, user.userId);
  }

  @Get('projects/:projectId/github-links')
  listByProject(@Param('projectId') projectId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.githubLinkService.listProjectLinks(projectId, user.userId);
  }

  @Delete('projects/:projectId/github-links/:linkId')
  remove(
    @Param('projectId') projectId: string,
    @Param('linkId') linkId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.githubLinkService.unlink(projectId, linkId, user.userId);
  }
}
