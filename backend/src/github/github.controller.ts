import { Body, Controller, Get, Param, Put, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/jwt-payload';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { ConnectGithubRepositoryDto } from './dto/github-repository.dto';
import { GithubService } from './github.service';

/** 프로젝트에 연결할 GitHub 저장소 목록·연결 및 연동 저장소의 Issue/PR 조회 API */
@Controller('projects/:projectId/github')
@UseGuards(JwtAuthGuard)
export class GithubController {
  constructor(private readonly githubService: GithubService) {}

  @Get('repos')
  listRepositories(@Param('projectId') projectId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.githubService.listRepositories(projectId, user.userId);
  }

  @Put('repository')
  connectRepository(
    @Param('projectId') projectId: string,
    @Body() body: ConnectGithubRepositoryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.githubService.connectRepository(projectId, body, user.userId);
  }

  @Get('issues')
  listIssues(
    @Param('projectId') projectId: string,
    @Query('state') state: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.githubService.listIssues(projectId, user.userId, state);
  }

  @Get('pulls')
  listPulls(
    @Param('projectId') projectId: string,
    @Query('state') state: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.githubService.listPulls(projectId, user.userId, state);
  }
}
