import { Controller, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { TaskIssueAiDraft } from '../ai/task-issue-ai-draft';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/jwt-payload';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { TaskIssueAiDraftsService } from './task-issue-ai-drafts.service';

/**
 * Task에서 AI로 GitHub Issue 초안 만들기 (11회차 팀원 B).
 * 팀원 A의 TaskIssuesController(GET draft, POST '')와 같은 경로 접두어를 쓰지만 하위 경로가 달라 겹치지 않는다.
 */
@Controller('tasks/:taskId/github-issues')
@UseGuards(JwtAuthGuard)
export class TaskIssueAiDraftsController {
  constructor(private readonly drafts: TaskIssueAiDraftsService) {}

  // 초안은 저장하지 않으므로 201이 아니라 200. 요청 본문은 받지 않는다.
  // AI 호출 비용·호출 제한을 쓰는 요청이라 GET이 아니라 POST로 둔다.
  @Post('ai-draft')
  @HttpCode(HttpStatus.OK)
  create(
    @Param('taskId') taskId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<TaskIssueAiDraft> {
    return this.drafts.generate(taskId, user.userId);
  }
}
