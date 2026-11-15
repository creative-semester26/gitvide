import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ErrorCode } from '../common/constants/error-code';
import { EncryptionService } from '../common/crypto/encryption.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { ProgressSnapshotsService } from '../snapshots/progress-snapshots.service';
import { formatDate, toSeoulDate } from '../snapshots/snapshot-date';
import { buildDiscordSummary } from './discord-summary';
import { findStalledTasks, linkActivityAt } from './stalled-tasks';

const DAY_MS = 24 * 60 * 60 * 1000;
// 웹훅 호출이 오래 걸려도 요청·일일 작업이 붙잡히지 않게 끊는다
const WEBHOOK_TIMEOUT_MS = 10_000;

export interface DiscordSummaryResultDto {
  /** ISO 8601 */
  sentAt: string;
  /** 보낸 메시지 본문 (화면에서 미리 확인용) */
  content: string;
}

/**
 * Discord 일일 요약 전송 (11회차 팀원 A).
 * - 수동 전송: POST /projects/:projectId/discord-summaries (OWNER·ADMIN, 웹훅 설정 확인용)
 * - 자동 전송: DailyJobsService가 하루 한 번 sendDailySummaries를 부른다
 * 웹훅 URL은 프로젝트 설정(PATCH /projects/:projectId의 discordWebhookUrl)에 암호화해 저장돼 있다.
 */
@Injectable()
export class DiscordService {
  private readonly logger = new Logger(DiscordService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly projectAccess: ProjectAccessService,
    private readonly snapshots: ProgressSnapshotsService,
    private readonly encryption: EncryptionService,
    private readonly config: ConfigService,
  ) {}

  async sendNow(projectId: string, userId: string, now = new Date()): Promise<DiscordSummaryResultDto> {
    await this.projectAccess.requireAdmin(projectId, userId);
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { discordWebhookUrl: true },
    });
    if (!project) {
      throw new NotFoundException({
        errorCode: ErrorCode.PROJECT_NOT_FOUND,
        message: '프로젝트를 찾을 수 없습니다.',
      });
    }
    if (!project.discordWebhookUrl) {
      throw new BadRequestException({
        errorCode: ErrorCode.DISCORD_WEBHOOK_NOT_CONFIGURED,
        message: '프로젝트 설정에서 Discord 웹훅 URL을 먼저 입력해 주세요.',
      });
    }
    return this.sendSummary(projectId, project.discordWebhookUrl, now);
  }

  /**
   * 웹훅이 설정된 프로젝트 중 오늘(서울 기준) 아직 요약을 보내지 않은 프로젝트에 보낸다.
   * 한 프로젝트가 실패해도 나머지는 계속 보낸다. 보낸 프로젝트 수를 돌려준다.
   */
  async sendDailySummaries(now = new Date()): Promise<number> {
    const today = toSeoulDate(now);
    const projects = await this.prisma.project.findMany({
      where: {
        discordWebhookUrl: { not: null },
        OR: [{ lastDiscordSummaryAt: null }, { lastDiscordSummaryAt: { lt: this.seoulMidnightUtc(today) } }],
      },
      select: { id: true, discordWebhookUrl: true },
    });

    let sent = 0;
    for (const project of projects) {
      try {
        await this.sendSummary(project.id, project.discordWebhookUrl!, now);
        sent += 1;
      } catch (error) {
        this.logger.warn(`Discord 일일 요약 전송 실패 (project ${project.id}): ${String(error)}`);
      }
    }
    return sent;
  }

  /** 요약을 만들어 보내고 lastDiscordSummaryAt을 남긴다. */
  async sendSummary(projectId: string, encryptedUrl: string, now: Date): Promise<DiscordSummaryResultDto> {
    const content = await this.buildContent(projectId, now);
    await this.postWebhook(this.encryption.decrypt(encryptedUrl), content);
    await this.prisma.project.update({
      where: { id: projectId },
      data: { lastDiscordSummaryAt: now },
    });
    return { sentAt: now.toISOString(), content };
  }

  async buildContent(projectId: string, now: Date): Promise<string> {
    const today = toSeoulDate(now);
    const snapshot = await this.snapshots.recordToday(projectId, now);
    const [project, previous, tasks] = await Promise.all([
      this.prisma.project.findUniqueOrThrow({
        where: { id: projectId },
        select: { name: true, dueDate: true },
      }),
      this.snapshots.findLatestBefore(projectId, today),
      this.prisma.task.findMany({
        where: { projectId },
        select: {
          id: true,
          parentId: true,
          title: true,
          status: true,
          updatedAt: true,
          // 정체 판정용 활동 시각. updatedAt은 동기화만 해도 바뀌므로 쓰지 않는다(stalled-tasks.ts linkActivityAt)
          githubLinks: { select: { createdAt: true, githubUpdatedAt: true } },
        },
      }),
    ]);

    const frontendUrl = this.config.get<string>('FRONTEND_URL');
    return buildDiscordSummary({
      projectName: project.name,
      date: formatDate(today),
      progress: snapshot.progress,
      previousProgress: previous?.progress ?? null,
      doneLeafCount: snapshot.doneLeafCount,
      totalLeafCount: snapshot.totalLeafCount,
      inProgressCount: snapshot.inProgressCount,
      stalledTasks: findStalledTasks(
        tasks.map(({ githubLinks, ...task }) => ({
          ...task,
          linkUpdatedAts: githubLinks.map(linkActivityAt),
        })),
        now,
      ),
      daysUntilDue: project.dueDate
        ? Math.round((project.dueDate.getTime() - today.getTime()) / DAY_MS)
        : null,
      dashboardUrl: frontendUrl ? `${frontendUrl.replace(/\/$/, '')}/projects/${projectId}/dashboard` : null,
    });
  }

  private async postWebhook(url: string, content: string): Promise<void> {
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // 멘션(@everyone, 사용자 지목)이 본문에 섞여도 알림이 가지 않게 막는다
        body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
        signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
      });
    } catch {
      throw this.webhookFailed('Discord에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    }

    if (response.status === 401 || response.status === 404) {
      throw this.webhookFailed('Discord 웹훅이 삭제되었거나 주소가 올바르지 않습니다. 웹훅 URL을 다시 입력해 주세요.');
    }
    if (!response.ok) {
      throw this.webhookFailed('Discord 메시지 전송에 실패했습니다. 잠시 후 다시 시도해 주세요.');
    }
  }

  private webhookFailed(message: string): BadGatewayException {
    return new BadGatewayException({ errorCode: ErrorCode.DISCORD_WEBHOOK_FAILED, message });
  }

  /** 서울 날짜(그날 UTC 자정으로 표현)의 서울 자정 시각 = UTC 전날 15:00 */
  private seoulMidnightUtc(seoulDate: Date): Date {
    return new Date(seoulDate.getTime() - 9 * 60 * 60 * 1000);
  }
}
