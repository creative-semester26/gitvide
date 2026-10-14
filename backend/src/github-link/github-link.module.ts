import { Module } from '@nestjs/common';
import { GithubLinkController } from './github-link.controller';
import { GithubLinkService } from './github-link.service';

/** Task/Project ↔ GitHub Issue·PR 매핑 저장 담당 (조회/동기화 로직은 팀원 B 모듈에서 호출). */
@Module({
  controllers: [GithubLinkController],
  providers: [GithubLinkService],
  exports: [GithubLinkService],
})
export class GithubLinkModule {}
