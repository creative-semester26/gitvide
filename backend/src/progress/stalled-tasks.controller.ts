import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/jwt-payload';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { ProgressService, StalledTasksResult } from './progress.service';

/**
 * Dashboard 정체 Task API (11회차 팀원 C). Discord 일일 요약과 같은 판정(findStalledTasks)을 그대로 쓴다.
 * 기준 문서: backend/docs/stalled-task-criteria.md
 */
@Controller('projects/:projectId/stalled-tasks')
@UseGuards(JwtAuthGuard)
export class StalledTasksController {
  constructor(private readonly progressService: ProgressService) {}

  @Get()
  get(
    @Param('projectId') projectId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<StalledTasksResult> {
    return this.progressService.getStalledTasks(projectId, user.userId);
  }
}
