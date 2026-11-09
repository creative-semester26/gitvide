import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { ProgressSnapshotsService } from '../snapshots/progress-snapshots.service';
import { formatDate, seoulHour, toSeoulDate } from '../snapshots/snapshot-date';
import { DiscordService } from './discord.service';

const CHECK_INTERVAL_MS = 10 * 60 * 1000;
const DEFAULT_HOUR = 9;

export interface DailyJobResultDto {
  /** YYYY-MM-DD (Asia/Seoul) */
  date: string;
  snapshotCount: number;
  discordSummaryCount: number;
}

/**
 * 하루 한 번 도는 작업 (팀원 A): 모든 프로젝트의 진행률 스냅샷 기록 → Discord 일일 요약 전송.
 *
 * 두 가지 방법으로 돌린다.
 * 1. 서버 안 타이머: 10분마다 확인해서 서울 기준 DAILY_JOB_HOUR시(기본 9시)가 지났고 오늘 아직 안 돌았으면 실행.
 * 2. 외부 크론: POST /internal/daily-jobs (헤더 x-cron-secret = CRON_SECRET).
 *    Render 무료 플랜처럼 요청이 없으면 서버가 잠드는 환경에서는 타이머가 돌지 않으므로 외부 크론이 깨운다.
 * 스냅샷은 같은 날 덮어쓰고 요약은 lastDiscordSummaryAt으로 하루 한 번만 보내므로, 두 방법이 겹쳐도 중복되지 않는다.
 * DAILY_JOBS_ENABLED=false이거나 테스트 환경이면 타이머를 켜지 않는다.
 */
@Injectable()
export class DailyJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DailyJobsService.name);
  private timer?: NodeJS.Timeout;
  private lastRunDate?: string;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly snapshots: ProgressSnapshotsService,
    private readonly discord: DiscordService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit(): void {
    const disabled =
      this.config.get<string>('DAILY_JOBS_ENABLED') === 'false' || process.env.NODE_ENV === 'test';
    if (disabled) return;
    this.timer = setInterval(() => void this.tick(), CHECK_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** 타이머가 부른다. 정해진 시각이 지났고 오늘 아직 안 돌았을 때만 실행한다. */
  async tick(now = new Date()): Promise<DailyJobResultDto | null> {
    const today = formatDate(toSeoulDate(now));
    if (this.lastRunDate === today || seoulHour(now) < this.jobHour()) return null;
    return this.run(now);
  }

  async run(now = new Date()): Promise<DailyJobResultDto> {
    const date = formatDate(toSeoulDate(now));
    if (this.running) return { date, snapshotCount: 0, discordSummaryCount: 0 };
    this.running = true;
    try {
      const projects = await this.prisma.project.findMany({ select: { id: true } });
      let snapshotCount = 0;
      for (const project of projects) {
        try {
          await this.snapshots.recordToday(project.id, now);
          snapshotCount += 1;
        } catch (error) {
          this.logger.warn(`진행률 스냅샷 기록 실패 (project ${project.id}): ${String(error)}`);
        }
      }
      const discordSummaryCount = await this.discord.sendDailySummaries(now);
      this.lastRunDate = date;
      this.logger.log(`일일 작업 완료 ${date}: 스냅샷 ${snapshotCount}건, Discord 요약 ${discordSummaryCount}건`);
      return { date, snapshotCount, discordSummaryCount };
    } finally {
      this.running = false;
    }
  }

  private jobHour(): number {
    const hour = Number(this.config.get<string>('DAILY_JOB_HOUR'));
    return Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : DEFAULT_HOUR;
  }
}
