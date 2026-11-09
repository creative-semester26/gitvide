import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { TokenModule } from '../auth/token.module';
import { GithubLinkModule } from '../github-link/github-link.module';
import { GithubModule } from '../github/github.module';
import { TasksModule } from '../tasks/tasks.module';
import { RepositoryTaskDraftApplyService } from './repository-task-draft-apply.service';
import { RepositoryTaskDraftsController } from './repository-task-drafts.controller';
import { RepositoryTaskDraftsService } from './repository-task-drafts.service';

/**
 * 기존 레포에서 Task Tree 만들기 (팀원 B 10주차).
 * - 초안 생성: POST /projects/:projectId/repository-task-drafts — GithubModule(조회), AiModule(AI·호출 제한)
 * - 초안 저장: POST /projects/:projectId/repository-task-drafts/apply — TasksModule(트리 저장), GithubLinkModule(매핑)
 * projects 모듈(팀원 A)은 쓰지 않는다.
 */
@Module({
  imports: [TokenModule, GithubModule, AiModule, TasksModule, GithubLinkModule],
  controllers: [RepositoryTaskDraftsController],
  providers: [RepositoryTaskDraftsService, RepositoryTaskDraftApplyService],
})
export class RepositoryTaskDraftsModule {}
