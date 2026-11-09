import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma, ProgressSnapshot } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { calculateProjectProgress } from '../progress/progress.calculator';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { addDays, formatDate, toSeoulDate } from './snapshot-date';

const DEFAULT_DAYS = 30;
const MAX_DAYS = 180;

type SnapshotClient = Pick<Prisma.TransactionClient, 'task' | 'progressSnapshot'>;

/** GET /projects/:projectId/progress-snapshots 응답 한 건 */
export interface ProgressSnapshotDto {
  /** YYYY-MM-DD (Asia/Seoul) */
  date: string;
  progress: number;
  totalLeafCount: number;
  doneLeafCount: number;
  inProgressCount: number;
  notStartedCount: number;
}

export const toProgressSnapshotDto = (snapshot: ProgressSnapshot): ProgressSnapshotDto => ({
  date: formatDate(snapshot.date),
  progress: snapshot.progress,
  totalLeafCount: snapshot.totalLeafCount,
  doneLeafCount: snapshot.doneLeafCount,
  inProgressCount: snapshot.inProgressCount,
  notStartedCount: snapshot.notStartedCount,
});

/**
 * 진행률 스냅샷 (9회차 팀원 A, 마감일 예측·Discord 요약용).
 * 진행률 계산은 진행률 API와 같은 calculateProjectProgress를 써서 두 값이 어긋나지 않게 한다.
 * 기록 시점: 동기화 성공 직후, 그리고 매일 정해진 시각의 일일 작업(DailyJobsService).
 */
@Injectable()
export class ProgressSnapshotsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectAccess: ProjectAccessService,
  ) {}

  /** 오늘(서울 기준) 스냅샷을 현재 Task 상태로 기록한다. 같은 날 이미 있으면 덮어쓴다. */
  async recordToday(
    projectId: string,
    now: Date = new Date(),
    client: SnapshotClient = this.prisma,
  ): Promise<ProgressSnapshot> {
    const tasks = await client.task.findMany({
      where: { projectId },
      select: { id: true, parentId: true, status: true },
    });
    const { projectProgress, leafCounts } = calculateProjectProgress(tasks);
    const values = {
      progress: projectProgress,
      totalLeafCount: leafCounts.total,
      doneLeafCount: leafCounts.done,
      inProgressCount: leafCounts.inProgress,
      notStartedCount: leafCounts.notStarted,
    };
    const date = toSeoulDate(now);

    return client.progressSnapshot.upsert({
      where: { projectId_date: { projectId, date } },
      create: { projectId, date, ...values },
      update: values,
    });
  }

  /** 최근 N일(오늘 포함) 스냅샷을 날짜 오름차순으로 돌려준다. 기록이 없는 날은 빠진다. */
  async listRecent(
    projectId: string,
    userId: string,
    daysInput?: unknown,
    now: Date = new Date(),
  ): Promise<ProgressSnapshotDto[]> {
    const days = this.parseDays(daysInput);
    await this.projectAccess.requireMember(projectId, userId);

    const from = addDays(toSeoulDate(now), -(days - 1));
    const snapshots = await this.prisma.progressSnapshot.findMany({
      where: { projectId, date: { gte: from } },
      orderBy: { date: 'asc' },
    });
    return snapshots.map(toProgressSnapshotDto);
  }

  /** 기준일 바로 전 기록(어제가 없으면 그 이전 가장 최근 기록). Discord 요약의 "변화량" 계산용 */
  async findLatestBefore(projectId: string, date: Date): Promise<ProgressSnapshot | null> {
    return this.prisma.progressSnapshot.findFirst({
      where: { projectId, date: { lt: date } },
      orderBy: { date: 'desc' },
    });
  }

  private parseDays(value: unknown): number {
    if (value === undefined || value === '') return DEFAULT_DAYS;
    const days = Number(value);
    if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_ERROR,
        message: `days는 1~${MAX_DAYS} 사이의 정수여야 합니다.`,
      });
    }
    return days;
  }
}
