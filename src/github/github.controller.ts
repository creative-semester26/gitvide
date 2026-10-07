import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/jwt-payload';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { GithubService } from './github.service';

/** 프로젝트 연동 저장소의 GitHub Issue/PR 조회 API */
@Controller('projects/:projectId/github')
@UseGuards(JwtAuthGuard)
export class GithubController {
  constructor(private readonly githubService: GithubService) {}

  @Get('issues')
  listIssues(@Param('projectId') projectId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.githubService.listIssues(projectId, user.userId);
  }

  @Get('pulls')
  listPulls(@Param('projectId') projectId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.githubService.listPulls(projectId, user.userId);
  }
}
