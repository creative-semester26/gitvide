import { Module } from '@nestjs/common';
import { TokenModule } from '../auth/token.module';
import { ProjectAccessModule } from '../project-access/project-access.module';
import { ProgressController } from './progress.controller';
import { ProgressService } from './progress.service';
import { StalledTasksController } from './stalled-tasks.controller';

/**
 * 리프 Task 기준 진행률 계산과 Dashboard 진행률 API(GET /projects/:projectId/progress, 팀원 B),
 * Dashboard 정체 Task API(GET /projects/:projectId/stalled-tasks, 11회차 팀원 C).
 */
@Module({
  imports: [TokenModule, ProjectAccessModule],
  controllers: [ProgressController, StalledTasksController],
  providers: [ProgressService],
  exports: [ProgressService],
})
export class ProgressModule {}
