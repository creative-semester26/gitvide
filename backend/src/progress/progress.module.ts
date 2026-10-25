import { Module } from '@nestjs/common';
import { ProjectAccessModule } from '../project-access/project-access.module';
import { ProgressService } from './progress.service';

/** 리프 Task 기준 진행률 계산(팀원 B). 라우트는 Dashboard API에서 연다. */
@Module({
  imports: [ProjectAccessModule],
  providers: [ProgressService],
  exports: [ProgressService],
})
export class ProgressModule {}
