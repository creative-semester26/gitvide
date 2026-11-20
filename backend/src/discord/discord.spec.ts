import { ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MemberRole, TaskStatus } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { EncryptionService } from '../common/crypto/encryption.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { ProgressSnapshotsService } from '../snapshots/progress-snapshots.service';
import { DailyJobsService } from './daily-jobs.service';
import { DailyJobsController } from './discord.controller';
import { buildDiscordSummary, DISCORD_CONTENT_MAX_LENGTH } from './discord-summary';
import { DiscordService } from './discord.service';
import { findStalledTasks } from './stalled-tasks';

const NOW = new Date('2026-11-08T00:30:00Z'); // 서울 09:30
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000);
const WEBHOOK = 'https://discord.com/api/webhooks/1/abc';

const config = (values: Record<string, string>) =>
  ({ get: (key: string) => values[key] }) as unknown as ConfigService;

describe('findStalledTasks (임시 기준, 팀원 B 기준 확정 전)', () => {
  const task = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    parentId: null,
    title: id,
    status: TaskStatus.IN_PROGRESS,
    updatedAt: daysAgo(0),
    linkUpdatedAts: [daysAgo(0)],
    ...extra,
  });

  it('진행 중 리프 중 연결이 없거나 3일 이상 업데이트가 없는 Task를 오래된 순으로 고른다', () => {
    const result = findStalledTasks(
      [
        task('fresh'),
        task('nolink', { linkUpdatedAts: [], updatedAt: daysAgo(1) }),
        task('idle', { updatedAt: daysAgo(5), linkUpdatedAts: [daysAgo(4)] }),
        task('done', { status: TaskStatus.DONE, linkUpdatedAts: [] }),
        task('todo', { status: TaskStatus.NOT_STARTED, linkUpdatedAts: [] }),
        task('parent', { linkUpdatedAts: [] }),
        task('child', { parentId: 'parent' }),
      ],
      NOW,
    );

    expect(result).toEqual([
      { id: 'idle', title: 'idle', reason: 'NO_RECENT_UPDATE', idleDays: 4 },
      { id: 'nolink', title: 'nolink', reason: 'NO_LINK', idleDays: 1 },
    ]);
  });

  it('연결 항목이 최근에 바뀌었으면 Task가 오래돼도 정체로 보지 않는다', () => {
    expect(
      findStalledTasks([task('a', { updatedAt: daysAgo(10), linkUpdatedAts: [daysAgo(1)] })], NOW),
    ).toEqual([]);
  });
});

describe('buildDiscordSummary', () => {
  const base = {
    projectName: 'GitVide',
    date: '2026-11-08',
    progress: 62,
    previousProgress: 55,
    doneLeafCount: 13,
    totalLeafCount: 21,
    inProgressCount: 4,
    stalledTasks: [],
    daysUntilDue: 37,
    dashboardUrl: 'https://gitvide.example/projects/p/dashboard',
  };

  it('진행률·변화량·마감일·대시보드 링크를 담는다', () => {
    const content = buildDiscordSummary(base);
    expect(content).toContain('**GitVide** 일일 요약 (2026-11-08)');
    expect(content).toContain('진행률 **62%** (지난 기록보다 +7%p) · 완료 13/21 · 진행 중 4');
    expect(content).toContain('D-37');
    expect(content).toContain('멈춰 있는 Task가 없습니다');
    expect(content).toContain('https://gitvide.example/projects/p/dashboard');
  });

  it('첫 기록이면 변화량을 빼고, 마감일이 없으면 마감 줄을 뺀다', () => {
    const content = buildDiscordSummary({ ...base, previousProgress: null, daysUntilDue: null });
    expect(content).not.toContain('지난 기록');
    expect(content).not.toContain('🗓');
  });

  it('정체 Task는 5건까지 적고 나머지는 줄인다. 담당자를 지목하지 않는다', () => {
    const stalledTasks = Array.from({ length: 7 }, (_, i) => ({
      id: `t${i}`,
      title: `작업 ${i}`,
      reason: i % 2 ? ('NO_LINK' as const) : ('NO_RECENT_UPDATE' as const),
      idleDays: 4,
    }));
    const content = buildDiscordSummary({ ...base, stalledTasks });

    expect(content).toContain('살펴볼 Task 7건');
    expect(content).toContain('- 작업 4');
    expect(content).not.toContain('- 작업 5');
    expect(content).toContain('외 2건');
    expect(content).not.toContain('@');
  });

  it('Discord 최대 길이(2000자)를 넘지 않는다', () => {
    const content = buildDiscordSummary({ ...base, projectName: '가'.repeat(3000) });
    expect(content.length).toBeLessThanOrEqual(DISCORD_CONTENT_MAX_LENGTH);
  });
});

describe('DiscordService', () => {
  let prisma: any;
  let access: { requireAdmin: jest.Mock };
  let snapshots: { recordToday: jest.Mock; findLatestBefore: jest.Mock };
  let fetchMock: jest.SpyInstance;
  let service: DiscordService;

  beforeEach(() => {
    prisma = {
      project: {
        findUnique: jest.fn().mockResolvedValue({ discordWebhookUrl: 'enc' }),
        findUniqueOrThrow: jest
          .fn()
          .mockResolvedValue({ name: 'GitVide', dueDate: new Date('2026-11-10T00:00:00Z') }),
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn().mockResolvedValue({}),
      },
      task: { findMany: jest.fn().mockResolvedValue([]) },
    };
    access = { requireAdmin: jest.fn().mockResolvedValue(MemberRole.ADMIN) };
    snapshots = {
      recordToday: jest.fn().mockResolvedValue({
        progress: 50,
        doneLeafCount: 1,
        totalLeafCount: 2,
        inProgressCount: 1,
      }),
      findLatestBefore: jest.fn().mockResolvedValue({ progress: 40 }),
    };
    fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(null, { status: 204 }));
    service = new DiscordService(
      prisma as PrismaService,
      access as unknown as ProjectAccessService,
      snapshots as unknown as ProgressSnapshotsService,
      { decrypt: jest.fn(() => WEBHOOK) } as unknown as EncryptionService,
      config({ FRONTEND_URL: 'https://gitvide.example/' }),
    );
  });

  afterEach(() => fetchMock.mockRestore());

  it('지금 보내기: 관리자 확인 → 요약 생성 → 멘션 없이 웹훅 전송 → 보낸 시각 기록', async () => {
    const result = await service.sendNow('project-1', 'admin-1', NOW);

    expect(access.requireAdmin).toHaveBeenCalledWith('project-1', 'admin-1');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(WEBHOOK);
    const body = JSON.parse(String(init.body));
    expect(body.allowed_mentions).toEqual({ parse: [] });
    expect(body.content).toContain('진행률 **50%** (지난 기록보다 +10%p)');
    expect(body.content).toContain('D-2');
    expect(body.content).toContain('https://gitvide.example/projects/project-1/dashboard');
    expect(prisma.project.update).toHaveBeenCalledWith({
      where: { id: 'project-1' },
      data: { lastDiscordSummaryAt: NOW },
    });
    expect(result).toEqual({ sentAt: NOW.toISOString(), content: body.content });
  });

  describe('정체 Task 활동 시각 (11회차 B, F1 수정)', () => {
    const leaf = (id: string, githubLinks: Array<Record<string, Date | null>>) => ({
      id,
      parentId: null,
      title: id,
      status: TaskStatus.IN_PROGRESS,
      updatedAt: daysAgo(5),
      githubLinks,
    });

    it('연결 항목은 GithubLink.updatedAt이 아니라 GitHub updated_at·연결 시각을 활동으로 본다', async () => {
      prisma.task.findMany.mockResolvedValue([
        // 방금 동기화했지만(updatedAt이 지금) GitHub 활동은 5일 전 → 정체
        leaf('synced-only', [{ createdAt: daysAgo(9), githubUpdatedAt: daysAgo(5), updatedAt: NOW }]),
        // GitHub 활동이 하루 전 → 정체 아님
        leaf('active', [{ createdAt: daysAgo(9), githubUpdatedAt: daysAgo(1) }]),
        // 동기화 전 기존 매핑 → 연결 시각(4일 전) 기준 정체
        leaf('legacy', [{ createdAt: daysAgo(4), githubUpdatedAt: null }]),
        // 연결 없음 → 기존대로 NO_LINK
        leaf('nolink', []),
      ]);

      const content = await service.buildContent('project-1', NOW);

      expect(prisma.task.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          select: expect.objectContaining({
            githubLinks: { select: { createdAt: true, githubUpdatedAt: true } },
          }),
        }),
      );
      expect(content).toContain('⏸ 살펴볼 Task 3건');
      expect(content).toContain('- synced-only — 5일째 업데이트가 없어요');
      expect(content).toContain('- legacy — 4일째 업데이트가 없어요');
      expect(content).toContain('- nolink — 진행 중이지만 연결된 Issue/PR이 없어요');
      expect(content).not.toContain('- active');
    });
  });

  it('웹훅이 없으면 DISCORD_WEBHOOK_NOT_CONFIGURED', async () => {
    prisma.project.findUnique.mockResolvedValue({ discordWebhookUrl: null });
    await expect(service.sendNow('project-1', 'admin-1')).rejects.toMatchObject({
      response: { errorCode: ErrorCode.DISCORD_WEBHOOK_NOT_CONFIGURED },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('일반 멤버는 보낼 수 없다', async () => {
    access.requireAdmin.mockRejectedValue(
      new ForbiddenException({ errorCode: ErrorCode.PROJECT_ACCESS_DENIED }),
    );
    await expect(service.sendNow('project-1', 'member-1')).rejects.toMatchObject({
      response: { errorCode: ErrorCode.PROJECT_ACCESS_DENIED },
    });
  });

  it.each([
    [404, '삭제'],
    [500, '실패'],
  ])('Discord가 %i로 응답하면 DISCORD_WEBHOOK_FAILED이고 보낸 시각을 남기지 않는다', async (status, text) => {
    fetchMock.mockResolvedValue(new Response(null, { status }));
    const error = await service.sendNow('project-1', 'admin-1').catch((e) => e);

    expect(error.getResponse()).toMatchObject({ errorCode: ErrorCode.DISCORD_WEBHOOK_FAILED });
    expect(error.getResponse().message).toContain(text);
    expect(prisma.project.update).not.toHaveBeenCalled();
  });

  it('일일 전송은 오늘(서울) 아직 안 보낸 프로젝트만 고르고, 하나가 실패해도 나머지는 보낸다', async () => {
    prisma.project.findMany.mockResolvedValue([
      { id: 'p1', discordWebhookUrl: 'enc' },
      { id: 'p2', discordWebhookUrl: 'enc' },
    ]);
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    await expect(service.sendDailySummaries(NOW)).resolves.toBe(1);
    expect(prisma.project.findMany).toHaveBeenCalledWith({
      where: {
        discordWebhookUrl: { not: null },
        // 서울 2026-11-08 00:00 = UTC 2026-11-07 15:00
        OR: [
          { lastDiscordSummaryAt: null },
          { lastDiscordSummaryAt: { lt: new Date('2026-11-07T15:00:00Z') } },
        ],
      },
      select: { id: true, discordWebhookUrl: true },
    });
  });
});

describe('DailyJobsService', () => {
  let prisma: any;
  let snapshots: { recordToday: jest.Mock };
  let discord: { sendDailySummaries: jest.Mock };
  const create = (values: Record<string, string> = {}) =>
    new DailyJobsService(
      prisma as PrismaService,
      snapshots as unknown as ProgressSnapshotsService,
      discord as unknown as DiscordService,
      config(values),
    );

  beforeEach(() => {
    prisma = { project: { findMany: jest.fn().mockResolvedValue([{ id: 'p1' }, { id: 'p2' }]) } };
    snapshots = { recordToday: jest.fn().mockResolvedValue({}) };
    discord = { sendDailySummaries: jest.fn().mockResolvedValue(1) };
  });

  it('모든 프로젝트의 스냅샷을 남기고 Discord 요약을 보낸다. 한 프로젝트가 실패해도 계속한다', async () => {
    snapshots.recordToday.mockRejectedValueOnce(new Error('db'));
    await expect(create().run(NOW)).resolves.toEqual({
      date: '2026-11-08',
      snapshotCount: 1,
      discordSummaryCount: 1,
    });
  });

  it('정해진 시각(기본 9시, 서울) 전에는 돌지 않고, 하루에 한 번만 돈다', async () => {
    const jobs = create();
    await expect(jobs.tick(new Date('2026-11-07T23:59:00Z'))).resolves.toBeNull(); // 서울 08:59
    await expect(jobs.tick(NOW)).resolves.not.toBeNull();
    await expect(jobs.tick(new Date('2026-11-08T05:00:00Z'))).resolves.toBeNull();
    await expect(jobs.tick(new Date('2026-11-09T01:00:00Z'))).resolves.not.toBeNull(); // 다음 날
  });

  it('DAILY_JOB_HOUR로 시각을 바꿀 수 있다', async () => {
    const jobs = create({ DAILY_JOB_HOUR: '18' });
    await expect(jobs.tick(NOW)).resolves.toBeNull();
    await expect(jobs.tick(new Date('2026-11-08T09:00:00Z'))).resolves.not.toBeNull(); // 서울 18:00
  });

  it('테스트 환경에서는 타이머를 켜지 않는다', () => {
    const jobs = create();
    const spy = jest.spyOn(global, 'setInterval');
    jobs.onModuleInit();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('DailyJobsController - 외부 크론', () => {
  const jobs = { run: jest.fn().mockResolvedValue({ date: '2026-11-08' }) };

  it('CRON_SECRET이 맞으면 실행한다', async () => {
    const controller = new DailyJobsController(
      jobs as unknown as DailyJobsService,
      config({ CRON_SECRET: 's3cret' }),
    );
    await expect(controller.run('s3cret')).resolves.toEqual({ date: '2026-11-08' });
  });

  it.each([
    ['틀린 값', 's3cret', 'wrong'],
    ['헤더 없음', 's3cret', undefined],
    ['서버에 CRON_SECRET 미설정', undefined, ''],
  ])('%s이면 FORBIDDEN', (_label, secret, header) => {
    const controller = new DailyJobsController(
      jobs as unknown as DailyJobsService,
      config(secret ? { CRON_SECRET: secret } : {}),
    );
    expect(() => controller.run(header)).toThrow(ForbiddenException);
  });
});
