import { Module } from '@nestjs/common';
import { TokenModule } from '../auth/token.module';
import { ProjectAccessModule } from '../project-access/project-access.module';
import { ProgressController } from './progress.controller';
import { ProgressService } from './progress.service';

/** 리프 Task 기준 진행률 계산과 Dashboard 진행률 API(GET /projects/:projectId/progress, 팀원 B). */
@Module({
  imports: [TokenModule, ProjectAccessModule],
  controllers: [ProgressController],
  providers: [ProgressService],
  exports: [ProgressService],
})
export class ProgressModule {}
