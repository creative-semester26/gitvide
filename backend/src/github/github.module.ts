import { Module } from '@nestjs/common';
import { TokenModule } from '../auth/token.module';
import { ProjectAccessModule } from '../project-access/project-access.module';
import { UsersModule } from '../users/users.module';
import { GithubController } from './github.controller';
import { GithubService } from './github.service';
import { UserGithubController } from './user-github.controller';

/** 프로젝트 연동 저장소 기준 GitHub REST API 호출 담당 (Issue/PR 매핑 저장은 GithubLinkModule). */
@Module({
  imports: [TokenModule, ProjectAccessModule, UsersModule],
  controllers: [GithubController, UserGithubController],
  providers: [GithubService],
  exports: [GithubService],
})
export class GithubModule {}
