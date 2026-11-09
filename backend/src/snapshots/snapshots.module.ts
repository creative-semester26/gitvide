import { Module } from '@nestjs/common';
import { TokenModule } from '../auth/token.module';
import { ProjectAccessModule } from '../project-access/project-access.module';
import { ProgressSnapshotsController } from './progress-snapshots.controller';
import { ProgressSnapshotsService } from './progress-snapshots.service';

/** 진행률 스냅샷 저장·조회 (팀원 A, 9회차). 동기화·일일 작업·Discord 요약이 함께 쓴다. */
@Module({
  imports: [TokenModule, ProjectAccessModule],
  controllers: [ProgressSnapshotsController],
  providers: [ProgressSnapshotsService],
  exports: [ProgressSnapshotsService],
})
export class SnapshotsModule {}
