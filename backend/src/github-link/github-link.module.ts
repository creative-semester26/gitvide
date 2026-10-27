import { Module } from '@nestjs/common';
import { TokenModule } from '../auth/token.module';
import { GithubModule } from '../github/github.module';
import { ProjectAccessModule } from '../project-access/project-access.module';
import { GithubLinkController } from './github-link.controller';
import { GithubLinkService } from './github-link.service';

/**
 * Task/Project ↔ GitHub Issue·PR 매핑 저장·조회·해제 API.
 * 등록 시 GitHub 존재 확인은 GithubModule(GithubService)을 거친다.
 */
@Module({
  imports: [TokenModule, ProjectAccessModule, GithubModule],
  controllers: [GithubLinkController],
  providers: [GithubLinkService],
  exports: [GithubLinkService],
})
export class GithubLinkModule {}
