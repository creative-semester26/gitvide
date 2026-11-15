import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { TokenModule } from '../auth/token.module';
import { GithubModule } from '../github/github.module';
import { TaskIssueAiDraftsController } from './task-issue-ai-drafts.controller';
import { TaskIssueAiDraftsService } from './task-issue-ai-drafts.service';

/**
 * Task에서 AI로 GitHub Issue 초안 만들기 (팀원 B, 11회차).
 * POST /tasks/:taskId/github-issues/ai-draft — GithubModule(저장소 확인·README), AiModule(AI·호출 제한).
 * 실제 Issue 생성·매핑은 task-issues 모듈(팀원 A)이 맡으며, 이 모듈은 그 모듈을 import하지 않는다.
 */
@Module({
  imports: [TokenModule, GithubModule, AiModule],
  controllers: [TaskIssueAiDraftsController],
  providers: [TaskIssueAiDraftsService],
})
export class TaskIssueAiDraftsModule {}
