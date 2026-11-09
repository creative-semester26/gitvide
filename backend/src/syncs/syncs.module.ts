import { Module } from '@nestjs/common';
import { TokenModule } from '../auth/token.module';
import { GithubModule } from '../github/github.module';
import { SnapshotsModule } from '../snapshots/snapshots.module';
import { TasksModule } from '../tasks/tasks.module';
import { SyncsController } from './syncs.controller';
import { SyncsService } from './syncs.service';

/**
 * 수동 GitHub 동기화 API (POST /projects/:projectId/syncs, 팀원 A 9주차).
 * GitHub 조회는 GithubModule(팀원 B), Task 완료 처리는 TasksModule을 거친다.
 */
@Module({
  imports: [TokenModule, GithubModule, TasksModule, SnapshotsModule],
  controllers: [SyncsController],
  providers: [SyncsService],
})
export class SyncsModule {}
