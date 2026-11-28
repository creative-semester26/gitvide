import { Controller, Get, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/jwt-payload';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { GithubRepositoryDto } from './dto/github-repository.dto';
import { GithubService } from './github.service';

/**
 * 프로젝트에 묶이지 않은 GitHub 조회 API (12회차 팀원 A).
 * 새 프로젝트 만들기 1단계에서 프로젝트를 만들기 전에 연결할 레포를 고르는 데 쓴다.
 */
@Controller('github')
@UseGuards(JwtAuthGuard)
export class UserGithubController {
  constructor(private readonly githubService: GithubService) {}

  @Get('repos')
  listRepositories(@CurrentUser() user: AuthenticatedUser): Promise<GithubRepositoryDto[]> {
    return this.githubService.listUserRepositories(user.userId);
  }
}
