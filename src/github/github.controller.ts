import { Controller, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { GithubService } from './github.service';

/** 프로젝트 연동 저장소의 GitHub Issue/PR 조회 API (endpoint는 다음 단계에서 추가). */
@Controller('projects/:projectId/github')
@UseGuards(JwtAuthGuard)
export class GithubController {
  constructor(private readonly githubService: GithubService) {}
}
