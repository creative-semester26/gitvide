import { Module } from '@nestjs/common';
import { TokenModule } from '../auth/token.module';
import { EncryptionModule } from '../common/crypto/encryption.module';
import { ProjectAccessModule } from '../project-access/project-access.module';
import { SnapshotsModule } from '../snapshots/snapshots.module';
import { DailyJobsService } from './daily-jobs.service';
import { DailyJobsController, DiscordSummariesController } from './discord.controller';
import { DiscordService } from './discord.service';

/** Discord 일일 요약과 하루 한 번 도는 작업(스냅샷 기록 포함). 팀원 A 11회차. */
@Module({
  imports: [TokenModule, ProjectAccessModule, SnapshotsModule, EncryptionModule],
  controllers: [DiscordSummariesController, DailyJobsController],
  providers: [DiscordService, DailyJobsService],
})
export class DiscordModule {}
