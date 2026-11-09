import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/jwt-payload';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { ProgressSnapshotDto, ProgressSnapshotsService } from './progress-snapshots.service';

/** 진행률 기록 조회. 마감일 기준 완료 예측(11회차 C, 여유 시) 화면이 쓴다. */
@Controller('projects/:projectId/progress-snapshots')
@UseGuards(JwtAuthGuard)
export class ProgressSnapshotsController {
  constructor(private readonly snapshots: ProgressSnapshotsService) {}

  @Get()
  list(
    @Param('projectId') projectId: string,
    @Query('days') days: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ProgressSnapshotDto[]> {
    return this.snapshots.listRecent(projectId, user.userId, days);
  }
}
