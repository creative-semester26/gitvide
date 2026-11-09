import { Module } from '@nestjs/common';
import { TokenModule } from '../auth/token.module';
import { GithubModule } from '../github/github.module';
import { ProjectAccessModule } from '../project-access/project-access.module';
import { TaskIssuesController } from './task-issues.controller';
import { TaskIssuesService } from './task-issues.service';

/** Task → GitHub Issue 생성 + 자동 매핑 (팀원 A, 10회차). GitHub 호출은 GithubModule(팀원 B)을 거친다. */
@Module({
  imports: [TokenModule, ProjectAccessModule, GithubModule],
  controllers: [TaskIssuesController],
  providers: [TaskIssuesService],
})
export class TaskIssuesModule {}
