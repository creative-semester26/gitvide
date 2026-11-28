import { ForbiddenException, NotFoundException } from '@nestjs/common';
import {
  GithubLinkState,
  GithubLinkType,
  LinkSuggestionReason,
  LinkSuggestionStatus,
  MemberRole,
  TaskStatus,
} from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { GithubService } from '../github/github.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { ProgressSnapshotsService } from '../snapshots/progress-snapshots.service';
import { createFakeTaskPrisma } from '../tasks/fixtures/fake-task-prisma';
import { TasksService } from '../tasks/tasks.service';
import { SyncsService } from './syncs.service';

const context = { owner: 'team', repo: 'repo', fullName: 'team/repo', accessToken: 'token' };

interface PullFixture {
  number: number;
  state: 'open' | 'closed';
  merged_at: string | null;
  body?: string | null;
  head?: { ref: string; repo?: { full_name: string; fork?: boolean } | null };
  base?: { repo: { full_name: string } };
  user?: { login: string };
  author_association?: string;
  title: string;
  html_url: string;
  updated_at?: string | null;
}

describe('SyncsService - 수동 GitHub 동기화', () => {
  let prisma: ReturnType<typeof createFakeTaskPrisma>;
  let tasksService: TasksService;
  let github: {
    getRepositoryContext: jest.Mock;
    /** 동기화는 상태와 GitHub updated_at을 함께 받는 getRepositoryItemStatus를 쓴다(11회차 B) */
    getRepositoryItemStatus: jest.Mock;
    requestRepository: jest.Mock;
  };
  let snapshots: { recordToday: jest.Mock };
  /** 매핑 자동 인식이 읽는 최근 PR 목록 */
  let pulls: PullFixture[];
  let service: SyncsService;
  let links: Array<{
    id: string;
    projectId: string;
    taskId: string | null;
    issuePrNumber: number;
    type: GithubLinkType;
    state: GithubLinkState;
    lastSyncedAt: Date | null;
    githubUpdatedAt?: Date | null;
  }>;
  /** 저장된 매핑 추천 */
  let suggestions: Array<Record<string, any>>;
  /** GitHub의 현재 상태. 키는 `${type}#${number}` */
  let remote: Map<string, GithubLinkState | 'missing'>;
  /** GitHub의 updated_at. 키는 `${type}#${number}`. 없으면 응답에 updated_at이 없는 것과 같다(null) */
  let remoteUpdatedAt: Map<string, Date>;

  const createTask = (title: string, parentId: string | null = null) =>
    tasksService.create('project-1', { title, parentId }, 'user-1');
  const statusOf = (id: string) => prisma.tasks.find((task: { id: string }) => task.id === id).status;
  const link = (
    taskId: string | null,
    issuePrNumber: number,
    type: GithubLinkType = GithubLinkType.ISSUE,
  ) => {
    links.push({
      id: `link-${links.length + 1}`,
      projectId: 'project-1',
      taskId,
      issuePrNumber,
      type,
      state: GithubLinkState.OPEN,
      lastSyncedAt: null,
    });
  };

  beforeEach(() => {
    prisma = createFakeTaskPrisma();
    links = [];
    remote = new Map();
    remoteUpdatedAt = new Map();
    pulls = [];
    prisma.githubLink.findMany = jest.fn(({ where }) =>
      Promise.resolve(
        links
          .filter((item) => item.projectId === where.projectId)
          .filter((item) => !where.type || item.type === where.type)
          .filter((item) => !where.issuePrNumber || where.issuePrNumber.in.includes(item.issuePrNumber))
          .map((item) => ({ ...item })),
      ),
    );
    prisma.githubLink.updateMany = jest.fn(({ where, data }) => {
      const targets = links.filter((candidate) => where.id.in.includes(candidate.id));
      targets.forEach((item) => Object.assign(item, data));
      return Promise.resolve({ count: targets.length });
    });
    prisma.githubLink.createMany = jest.fn(({ data }) => {
      for (const item of data) links.push({ id: `link-${links.length + 1}`, ...item });
      return Promise.resolve({ count: data.length });
    });
    prisma.project.update = jest.fn().mockResolvedValue({});
    suggestions = [];
    prisma.linkSuggestion = {
      findMany: jest.fn(({ where }) =>
        Promise.resolve(
          suggestions
            .filter((item) => item.projectId === where.projectId)
            .filter((item) => where.issuePrNumber.in.includes(item.issuePrNumber))
            .map((item) => ({ ...item })),
        ),
      ),
      update: jest.fn(({ where, data }) => {
        const target = suggestions.find((item) => item.id === where.id);
        Object.assign(target!, data);
        return Promise.resolve({ ...target });
      }),
      createMany: jest.fn(({ data }) => {
        for (const item of data) {
          suggestions.push({ id: `suggestion-${suggestions.length + 1}`, status: LinkSuggestionStatus.PENDING, ...item });
        }
        return Promise.resolve({ count: data.length });
      }),
    };

    const access = {
      requireMember: jest.fn().mockResolvedValue(MemberRole.MEMBER),
      requireAdmin: jest.fn().mockResolvedValue(MemberRole.ADMIN),
    };
    tasksService = new TasksService(prisma as PrismaService, access as unknown as ProjectAccessService);

    github = {
      getRepositoryContext: jest.fn().mockResolvedValue(context),
      getRepositoryItemStatus: jest.fn((_ctx, type: GithubLinkType, number: number) => {
        const state = remote.get(`${type}#${number}`) ?? GithubLinkState.OPEN;
        if (state === 'missing') {
          return Promise.reject(
            new NotFoundException({ errorCode: ErrorCode.GITHUB_ITEM_NOT_FOUND, message: '없음' }),
          );
        }
        return Promise.resolve({
          state,
          githubUpdatedAt: remoteUpdatedAt.get(`${type}#${number}`) ?? null,
        });
      }),
      requestRepository: jest.fn(() => Promise.resolve(pulls)),
    };
    snapshots = { recordToday: jest.fn().mockResolvedValue({}) };
    service = new SyncsService(
      prisma as PrismaService,
      github as unknown as GithubService,
      tasksService,
      snapshots as unknown as ProgressSnapshotsService,
    );
  });

  it('매핑 상태와 lastSyncedAt을 갱신하고, 닫힌 Issue가 연결된 Task를 DONE으로 올린다', async () => {
    const task = await createTask('로그인');
    const other = await createTask('대시보드');
    link(task.id, 1);
    link(other.id, 2);
    remote.set(`${GithubLinkType.ISSUE}#1`, GithubLinkState.CLOSED);

    const result = await service.sync('project-1', 'user-1');

    expect(github.getRepositoryContext).toHaveBeenCalledWith('project-1', 'user-1');
    expect(result).toEqual({
      syncedAt: expect.any(String),
      updatedTaskCount: 1,
      syncedLinkCount: 2,
      suggestedCount: 0,
    });
    expect(statusOf(task.id)).toBe(TaskStatus.DONE);
    expect(statusOf(other.id)).toBe(TaskStatus.NOT_STARTED);
    expect(links[0]).toMatchObject({ state: GithubLinkState.CLOSED, lastSyncedAt: new Date(result.syncedAt) });
    expect(prisma.project.update).toHaveBeenCalledWith({
      where: { id: 'project-1' },
      data: { lastSyncedAt: new Date(result.syncedAt) },
    });
  });

  it('병합된 PR도 완료로 보고, 연결된 항목이 하나라도 열려 있으면 완료하지 않는다', async () => {
    const merged = await createTask('PR 병합');
    const partial = await createTask('일부만 끝남');
    link(merged.id, 10, GithubLinkType.PR);
    link(partial.id, 11, GithubLinkType.PR);
    link(partial.id, 12);
    remote.set(`${GithubLinkType.PR}#10`, GithubLinkState.MERGED);
    remote.set(`${GithubLinkType.PR}#11`, GithubLinkState.MERGED);

    const result = await service.sync('project-1', 'user-1');

    expect(result.updatedTaskCount).toBe(1);
    expect(statusOf(merged.id)).toBe(TaskStatus.DONE);
    expect(statusOf(partial.id)).toBe(TaskStatus.NOT_STARTED);
  });

  describe('병합 없이 닫힌 PR (12회차: 거절된 PR로 진행률이 오르지 않게)', () => {
    it('병합 없이 닫힌 PR만 연결된 Task는 완료하지 않는다', async () => {
      const task = await createTask('거절된 PR');
      link(task.id, 20, GithubLinkType.PR);
      remote.set(`${GithubLinkType.PR}#20`, GithubLinkState.CLOSED);

      const result = await service.sync('project-1', 'user-1');

      expect(result.updatedTaskCount).toBe(0);
      expect(statusOf(task.id)).toBe(TaskStatus.NOT_STARTED);
      // 매핑 상태는 GitHub 그대로 저장한다(완료 판정에서만 뺀다).
      expect(links[0]).toMatchObject({ state: GithubLinkState.CLOSED });
    });

    it('거절된 PR은 판정에서 빼므로, 다시 올린 PR이 병합되면 완료한다', async () => {
      const task = await createTask('다시 올린 PR');
      link(task.id, 21, GithubLinkType.PR);
      link(task.id, 22, GithubLinkType.PR);
      remote.set(`${GithubLinkType.PR}#21`, GithubLinkState.CLOSED);
      remote.set(`${GithubLinkType.PR}#22`, GithubLinkState.MERGED);

      const result = await service.sync('project-1', 'user-1');

      expect(result.updatedTaskCount).toBe(1);
      expect(statusOf(task.id)).toBe(TaskStatus.DONE);
    });

    it('거절된 PR이 있어도 다른 연결 항목이 열려 있으면 완료하지 않는다', async () => {
      const task = await createTask('Issue는 아직 열림');
      link(task.id, 23, GithubLinkType.PR);
      link(task.id, 24);
      remote.set(`${GithubLinkType.PR}#23`, GithubLinkState.CLOSED);

      const result = await service.sync('project-1', 'user-1');

      expect(result.updatedTaskCount).toBe(0);
      expect(statusOf(task.id)).toBe(TaskStatus.NOT_STARTED);
    });

    it('Issue는 지금처럼 닫히면 완료로 본다(Issue에는 병합이 없다)', async () => {
      const task = await createTask('Issue와 병합된 PR');
      link(task.id, 25);
      link(task.id, 26, GithubLinkType.PR);
      remote.set(`${GithubLinkType.ISSUE}#25`, GithubLinkState.CLOSED);
      remote.set(`${GithubLinkType.PR}#26`, GithubLinkState.MERGED);

      const result = await service.sync('project-1', 'user-1');

      expect(result.updatedTaskCount).toBe(1);
      expect(statusOf(task.id)).toBe(TaskStatus.DONE);
    });
  });

  it('하위 Task가 끝나지 않은 Task는 완료하지 않고, 상위 Task는 IN_PROGRESS로 반영한다', async () => {
    const parent = await createTask('상위');
    const child = await createTask('하위', parent.id);
    await createTask('남은 하위', parent.id);
    link(parent.id, 1);
    link(child.id, 2);
    remote.set(`${GithubLinkType.ISSUE}#1`, GithubLinkState.CLOSED);
    remote.set(`${GithubLinkType.ISSUE}#2`, GithubLinkState.CLOSED);

    const result = await service.sync('project-1', 'user-1');

    expect(result.updatedTaskCount).toBe(1);
    expect(statusOf(child.id)).toBe(TaskStatus.DONE);
    expect(statusOf(parent.id)).toBe(TaskStatus.IN_PROGRESS);
  });

  it('하위와 상위가 함께 끝나면 하위부터 처리해 둘 다 완료한다', async () => {
    const parent = await createTask('상위');
    const child = await createTask('하위', parent.id);
    link(parent.id, 1);
    link(child.id, 2);
    remote.set(`${GithubLinkType.ISSUE}#1`, GithubLinkState.CLOSED);
    remote.set(`${GithubLinkType.ISSUE}#2`, GithubLinkState.CLOSED);

    const result = await service.sync('project-1', 'user-1');

    expect(result.updatedTaskCount).toBe(2);
    expect(statusOf(parent.id)).toBe(TaskStatus.DONE);
  });

  it('다시 열린 Issue가 있어도 이미 완료된 Task를 되돌리지 않는다', async () => {
    const task = await createTask('완료된 작업');
    await tasksService.updateStatus('project-1', task.id, { status: TaskStatus.DONE }, 'user-1');
    link(task.id, 1);

    const result = await service.sync('project-1', 'user-1');

    expect(result.updatedTaskCount).toBe(0);
    expect(statusOf(task.id)).toBe(TaskStatus.DONE);
  });

  it('GitHub에서 사라진 항목은 건너뛰고 저장값을 유지한다', async () => {
    const task = await createTask('작업');
    link(task.id, 1);
    link(task.id, 2);
    remote.set(`${GithubLinkType.ISSUE}#1`, 'missing');
    remote.set(`${GithubLinkType.ISSUE}#2`, GithubLinkState.CLOSED);

    const result = await service.sync('project-1', 'user-1');

    expect(result.syncedLinkCount).toBe(1);
    expect(links[0]).toMatchObject({ state: GithubLinkState.OPEN, lastSyncedAt: null });
    // 사라진 #1의 저장값(OPEN) 때문에 Task는 아직 완료하지 않는다.
    expect(statusOf(task.id)).toBe(TaskStatus.NOT_STARTED);
  });

  it('Task가 삭제된 프로젝트 단위 매핑은 상태만 갱신한다', async () => {
    link(null, 1);
    remote.set(`${GithubLinkType.ISSUE}#1`, GithubLinkState.CLOSED);

    const result = await service.sync('project-1', 'user-1');

    expect(result).toMatchObject({ updatedTaskCount: 0, syncedLinkCount: 1 });
    expect(links[0].state).toBe(GithubLinkState.CLOSED);
  });

  it('매핑이 없어도 동기화 시각은 저장한다', async () => {
    const result = await service.sync('project-1', 'user-1');

    expect(result).toMatchObject({ updatedTaskCount: 0, syncedLinkCount: 0 });
    expect(prisma.project.update).toHaveBeenCalledTimes(1);
  });

  it('GitHub 호출이 중간에 실패하면 아무것도 저장하지 않는다', async () => {
    const task = await createTask('작업');
    link(task.id, 1);
    github.getRepositoryItemStatus.mockRejectedValue(
      new ForbiddenException({ errorCode: ErrorCode.GITHUB_TOKEN_INVALID }),
    );

    await expect(service.sync('project-1', 'user-1')).rejects.toMatchObject({
      response: { errorCode: ErrorCode.GITHUB_TOKEN_INVALID },
    });
    expect(prisma.githubLink.updateMany).not.toHaveBeenCalled();
    expect(prisma.project.update).not.toHaveBeenCalled();
  });

  it('권한·저장소 확인에서 실패하면 GitHub를 호출하지 않는다', async () => {
    github.getRepositoryContext.mockRejectedValue(
      new ForbiddenException({ errorCode: ErrorCode.PROJECT_ACCESS_DENIED }),
    );

    await expect(service.sync('project-1', 'outsider')).rejects.toMatchObject({
      response: { errorCode: ErrorCode.PROJECT_ACCESS_DENIED },
    });
    expect(github.getRepositoryItemStatus).not.toHaveBeenCalled();
  });

  it('동기화가 끝나면 같은 트랜잭션에서 오늘 진행률 스냅샷을 남긴다', async () => {
    const result = await service.sync('project-1', 'user-1');

    expect(snapshots.recordToday).toHaveBeenCalledWith('project-1', new Date(result.syncedAt), prisma);
  });

  it('매핑 상태는 같은 상태끼리 묶어 한 번에 갱신한다', async () => {
    const task = await createTask('작업');
    link(task.id, 1);
    link(task.id, 2);
    link(task.id, 3);
    remote.set(`${GithubLinkType.ISSUE}#1`, GithubLinkState.CLOSED);
    remote.set(`${GithubLinkType.ISSUE}#2`, GithubLinkState.CLOSED);

    await service.sync('project-1', 'user-1');

    // CLOSED 2건 한 번, OPEN 1건 한 번
    expect(prisma.githubLink.updateMany).toHaveBeenCalledTimes(2);
  });

  describe('GitHub updated_at 저장 (정체 판정용 githubUpdatedAt, 11회차 B)', () => {
    const T1 = new Date('2026-11-01T00:00:00Z');
    const T2 = new Date('2026-11-05T00:00:00Z');

    it('GitHub의 updated_at을 githubUpdatedAt에 저장하고, lastSyncedAt은 기존대로 동기화 시각이다', async () => {
      const task = await createTask('작업');
      link(task.id, 1);
      remoteUpdatedAt.set(`${GithubLinkType.ISSUE}#1`, T1);

      const result = await service.sync('project-1', 'user-1');

      expect(links[0]).toMatchObject({
        state: GithubLinkState.OPEN,
        githubUpdatedAt: T1,
        lastSyncedAt: new Date(result.syncedAt),
      });
      expect(github.getRepositoryItemStatus).toHaveBeenCalledTimes(1);
    });

    it('GitHub 활동이 없으면 반복 동기화해도 githubUpdatedAt은 그대로고, 상태별 한 번 갱신도 그대로다', async () => {
      const task = await createTask('작업');
      link(task.id, 1);
      link(task.id, 2);
      remoteUpdatedAt.set(`${GithubLinkType.ISSUE}#1`, T1);
      remoteUpdatedAt.set(`${GithubLinkType.ISSUE}#2`, T2);
      await service.sync('project-1', 'user-1');
      prisma.githubLink.updateMany.mockClear();

      const second = await service.sync('project-1', 'user-1');

      expect(links.map((item) => item.githubUpdatedAt)).toEqual([T1, T2]);
      expect(links[0].lastSyncedAt).toEqual(new Date(second.syncedAt));
      // 둘 다 OPEN이고 updated_at이 저장값과 같으므로 기존처럼 한 번에 갱신하고 githubUpdatedAt은 쓰지 않는다
      expect(prisma.githubLink.updateMany).toHaveBeenCalledTimes(1);
      expect(prisma.githubLink.updateMany.mock.calls[0][0].data).toEqual({
        state: GithubLinkState.OPEN,
        lastSyncedAt: new Date(second.syncedAt),
      });
    });

    it('updated_at이 바뀐 매핑만 따로 묶어 새 값을 쓴다', async () => {
      const task = await createTask('작업');
      link(task.id, 1);
      link(task.id, 2);
      remoteUpdatedAt.set(`${GithubLinkType.ISSUE}#1`, T1);
      remoteUpdatedAt.set(`${GithubLinkType.ISSUE}#2`, T1);
      await service.sync('project-1', 'user-1');
      prisma.githubLink.updateMany.mockClear();
      remoteUpdatedAt.set(`${GithubLinkType.ISSUE}#2`, T2);

      await service.sync('project-1', 'user-1');

      expect(links.map((item) => item.githubUpdatedAt)).toEqual([T1, T2]);
      expect(prisma.githubLink.updateMany).toHaveBeenCalledTimes(2);
      const written = prisma.githubLink.updateMany.mock.calls.map(([args]: [unknown]) => args);
      expect(written).toEqual(
        expect.arrayContaining([
          { where: { id: { in: ['link-1'] } }, data: expect.not.objectContaining({ githubUpdatedAt: expect.anything() }) },
          { where: { id: { in: ['link-2'] } }, data: expect.objectContaining({ githubUpdatedAt: T2 }) },
        ]),
      );
    });

    it('GitHub가 updated_at을 주지 않으면 저장값을 지우지 않는다', async () => {
      const task = await createTask('작업');
      link(task.id, 1);
      links[0].githubUpdatedAt = T1;

      await service.sync('project-1', 'user-1');

      expect(links[0].githubUpdatedAt).toEqual(T1);
    });

    it('GitHub에서 사라진 항목은 githubUpdatedAt도 건드리지 않는다', async () => {
      const task = await createTask('작업');
      link(task.id, 1);
      links[0].githubUpdatedAt = T1;
      remote.set(`${GithubLinkType.ISSUE}#1`, 'missing');

      await service.sync('project-1', 'user-1');

      expect(links[0]).toMatchObject({ githubUpdatedAt: T1, lastSyncedAt: null });
    });

    it('상태가 바뀌면서 updated_at도 바뀐 매핑은 새 상태와 새 값을 함께 쓰고 Task 완료 규칙은 그대로다', async () => {
      const task = await createTask('작업');
      link(task.id, 1);
      remote.set(`${GithubLinkType.ISSUE}#1`, GithubLinkState.CLOSED);
      remoteUpdatedAt.set(`${GithubLinkType.ISSUE}#1`, T2);

      const result = await service.sync('project-1', 'user-1');

      expect(links[0]).toMatchObject({ state: GithubLinkState.CLOSED, githubUpdatedAt: T2 });
      expect(result.updatedTaskCount).toBe(1);
      expect(statusOf(task.id)).toBe(TaskStatus.DONE);
    });
  });

  it('같은 프로젝트의 동기화가 진행 중이면 SYNC_IN_PROGRESS로 거절하고, 끝나면 다시 받는다', async () => {
    let release!: () => void;
    github.getRepositoryContext.mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve(context))),
    );

    const first = service.sync('project-1', 'user-1');
    await expect(service.sync('project-1', 'user-1')).rejects.toMatchObject({
      response: { errorCode: ErrorCode.SYNC_IN_PROGRESS },
    });
    // 다른 프로젝트는 막지 않는다
    await expect(service.sync('project-2', 'user-1')).resolves.toBeDefined();

    release();
    await first;
    await expect(service.sync('project-1', 'user-1')).resolves.toBeDefined();
  });

  it('실패한 동기화도 잠금을 풀어 다음 요청을 받는다', async () => {
    github.getRepositoryContext.mockRejectedValueOnce(
      new ForbiddenException({ errorCode: ErrorCode.PROJECT_ACCESS_DENIED }),
    );
    await expect(service.sync('project-1', 'user-1')).rejects.toBeDefined();
    await expect(service.sync('project-1', 'user-1')).resolves.toBeDefined();
  });

  describe('매핑 자동 인식 (PR 본문·브랜치의 Task 표기)', () => {
    // 실제 Task id는 cuid(소문자·숫자, 하이픈 없음)다. 메모리 저장소의 기본 id(task-1)와 달라 직접 넣는다.
    let sequence = 0;
    const createCuidTask = async (title: string) => {
      const task = await createTask(title);
      sequence += 1;
      const row = prisma.tasks.find((item: { id: string }) => item.id === task.id);
      row.id = `cm3x${sequence}abcdefghijklmnop`;
      return { id: row.id as string };
    };
    const pull = (number: number, extra: Partial<PullFixture> = {}): PullFixture => ({
      number,
      state: 'open',
      merged_at: null,
      title: `PR ${number}`,
      html_url: `https://github.com/team/repo/pull/${number}`,
      ...extra,
    });

    it('PR 본문의 Task: <id>와 브랜치 task/<id>-설명을 인식해 매핑 추천을 만들고, 바로 매핑하지는 않는다', async () => {
      const login = await createCuidTask('로그인');
      const dashboard = await createCuidTask('대시보드');
      pulls.push(
        pull(21, {
          body: `로그인 화면 구현\n\nTask: ${login.id}`,
          user: { login: 'yujin' },
          author_association: 'MEMBER',
          head: { ref: 'feature/login', repo: { full_name: 'team/repo', fork: false } },
          base: { repo: { full_name: 'team/repo' } },
        }),
      );
      pulls.push(pull(22, { head: { ref: `task/${dashboard.id}-chart` } }));
      pulls.push(pull(23, { body: '관계없는 PR' }));

      const result = await service.sync('project-1', 'user-1');

      expect(result.suggestedCount).toBe(2);
      expect(github.requestRepository).toHaveBeenCalledWith(context, '/pulls', {
        state: 'all',
        sort: 'updated',
        direction: 'desc',
        per_page: 100,
      });
      expect(links).toEqual([]);
      expect(suggestions).toEqual([
        expect.objectContaining({
          taskId: login.id,
          issuePrNumber: 21,
          reason: LinkSuggestionReason.BODY,
          author: 'yujin',
          authorAssociation: 'MEMBER',
          headRepoIsFork: false,
          branch: 'feature/login',
          githubState: GithubLinkState.OPEN,
          status: LinkSuggestionStatus.PENDING,
        }),
        expect.objectContaining({
          taskId: dashboard.id,
          issuePrNumber: 22,
          reason: LinkSuggestionReason.BRANCH,
          branch: `task/${dashboard.id}-chart`,
        }),
      ]);
    });

    it('외부인이 연 PR을 열었다 닫아도 추천만 남고 Task는 완료되지 않는다', async () => {
      const task = await createCuidTask('배포');
      pulls.push(
        pull(30, {
          state: 'closed',
          body: `Task: ${task.id}`,
          user: { login: 'stranger' },
          author_association: 'NONE',
          head: { ref: 'patch-1', repo: { full_name: 'stranger/repo', fork: true } },
          base: { repo: { full_name: 'team/repo' } },
        }),
      );

      const result = await service.sync('project-1', 'user-1');

      expect(result).toMatchObject({ suggestedCount: 1, updatedTaskCount: 0 });
      expect(links).toEqual([]);
      expect(statusOf(task.id)).toBe(TaskStatus.NOT_STARTED);
      expect(suggestions[0]).toMatchObject({
        authorAssociation: 'NONE',
        headRepoIsFork: true,
        githubState: GithubLinkState.CLOSED,
      });
    });

    it('포크 여부는 fork 표시, 다른 저장소 이름, 삭제된 포크(repo가 null) 어느 쪽이든 포크로 본다', async () => {
      const a = await createCuidTask('가');
      const b = await createCuidTask('나');
      const c = await createCuidTask('다');
      pulls.push(
        pull(61, {
          body: `Task: ${a.id}`,
          head: { ref: 'x', repo: { full_name: 'team/repo', fork: true } },
          base: { repo: { full_name: 'team/repo' } },
        }),
      );
      pulls.push(
        pull(62, {
          body: `Task: ${b.id}`,
          head: { ref: 'y', repo: { full_name: 'other/repo' } },
          base: { repo: { full_name: 'team/repo' } },
        }),
      );
      pulls.push(pull(63, { body: `Task: ${c.id}`, head: { ref: 'z', repo: null } }));

      await service.sync('project-1', 'user-1');

      expect(suggestions.map((item) => item.headRepoIsFork)).toEqual([true, true, true]);
    });

    it('수락해서 만들어진 매핑은 PR이 병합되면 Task를 완료한다(사람이 확인한 매핑)', async () => {
      const task = await createCuidTask('배포');
      link(task.id, 31, GithubLinkType.PR);
      remote.set(`${GithubLinkType.PR}#31`, GithubLinkState.MERGED);

      const result = await service.sync('project-1', 'user-1');

      expect(result).toMatchObject({ suggestedCount: 0, updatedTaskCount: 1 });
      expect(statusOf(task.id)).toBe(TaskStatus.DONE);
    });

    it('이미 매핑된 PR, 다른 프로젝트·없는 Task id는 추천하지 않는다', async () => {
      const task = await createCuidTask('작업');
      const other = await createCuidTask('다른 작업');
      link(other.id, 40, GithubLinkType.PR);
      prisma.tasks.push({ ...prisma.tasks[0], id: 'foreigntask', projectId: 'project-2' });
      pulls.push(pull(40, { body: `Task: ${task.id}` }));
      pulls.push(pull(41, { body: 'Task: foreigntask' }));
      pulls.push(pull(42, { body: 'Task: nosuchtask' }));

      const result = await service.sync('project-1', 'user-1');

      expect(result.suggestedCount).toBe(0);
      expect(suggestions).toEqual([]);
      expect(links).toHaveLength(1);
      expect(links[0].taskId).toBe(other.id);
    });

    it('본문에 Task가 여러 개면 프로젝트에 있는 첫 번째 Task 하나만 추천한다', async () => {
      const first = await createCuidTask('첫째');
      const second = await createCuidTask('둘째');
      pulls.push(pull(50, { body: `Task: nosuchtask\nTask: ${first.id}\nTask: ${second.id}` }));

      await service.sync('project-1', 'user-1');

      expect(suggestions).toEqual([expect.objectContaining({ taskId: first.id, issuePrNumber: 50 })]);
    });

    it('같은 PR을 다시 동기화해도 추천은 한 건이고, 확인 대기 중인 추천은 PR 상태만 새로 고친다', async () => {
      const task = await createCuidTask('작업');
      pulls.push(pull(70, { body: `Task: ${task.id}`, title: '처음 제목' }));
      await service.sync('project-1', 'user-1');

      pulls[0] = pull(70, { body: `Task: ${task.id}`, title: '바뀐 제목', state: 'closed', merged_at: '2026-11-15T00:00:00Z' });
      const second = await service.sync('project-1', 'user-1');

      expect(second.suggestedCount).toBe(0);
      expect(suggestions).toEqual([
        expect.objectContaining({ title: '바뀐 제목', githubState: GithubLinkState.MERGED }),
      ]);
    });

    it('무시했거나 이미 수락한 PR은 다시 추천하지 않는다', async () => {
      const task = await createCuidTask('작업');
      pulls.push(pull(80, { body: `Task: ${task.id}`, title: '그대로' }));
      await service.sync('project-1', 'user-1');
      suggestions[0].status = LinkSuggestionStatus.DISMISSED;

      pulls[0] = pull(80, { body: `Task: ${task.id}`, title: '바뀜' });
      const result = await service.sync('project-1', 'user-1');

      expect(result.suggestedCount).toBe(0);
      expect(suggestions).toEqual([
        expect.objectContaining({ title: '그대로', status: LinkSuggestionStatus.DISMISSED }),
      ]);
    });

    it('Task를 적은 PR은 추천만 남기고 매핑은 만들지 않는다(updated_at은 수락해 매핑이 된 뒤 동기화부터 저장, 추가 GitHub 호출 없음)', async () => {
      const task = await createCuidTask('자동');
      pulls.push(pull(60, { body: `Task: ${task.id}`, updated_at: '2026-11-04T09:00:00Z' }));
      pulls.push(pull(61, { head: { ref: `task/${task.id}-x` }, updated_at: null }));

      await service.sync('project-1', 'user-1');

      expect(links).toEqual([]);
      expect(suggestions).toHaveLength(2);
      expect(github.requestRepository).toHaveBeenCalledTimes(1);
      expect(github.getRepositoryItemStatus).not.toHaveBeenCalled();
    });

    it('PR 목록 조회가 실패하면 동기화 전체를 실패시키고 아무것도 저장하지 않는다', async () => {
      github.requestRepository.mockRejectedValueOnce(
        new ForbiddenException({ errorCode: ErrorCode.GITHUB_API_ERROR }),
      );

      await expect(service.sync('project-1', 'user-1')).rejects.toMatchObject({
        response: { errorCode: ErrorCode.GITHUB_API_ERROR },
      });
      expect(prisma.project.update).not.toHaveBeenCalled();
    });

    describe('내용 기반 추천 (12회차 B, Task 표기가 없는 열린 PR)', () => {
      const OAUTH_TITLE = 'feat(auth): implement GitHub OAuth login flow';
      const markDone = (id: string) => {
        prisma.tasks.find((item: { id: string }) => item.id === id).status = TaskStatus.DONE;
      };

      it('표기가 없는 열린 PR을 제목·본문이 비슷한 Task로 추천하고 근거를 저장한다(매핑은 만들지 않음)', async () => {
        const oauth = await createCuidTask('GitHub OAuth 로그인 흐름 구현');
        await createCuidTask('Dashboard 진행률 차트');
        pulls.push(pull(90, { title: OAUTH_TITLE, user: { login: 'yujin' }, author_association: 'MEMBER' }));

        const result = await service.sync('project-1', 'user-1');

        expect(result.suggestedCount).toBe(1);
        expect(links).toEqual([]);
        expect(statusOf(oauth.id)).toBe(TaskStatus.NOT_STARTED);
        expect(suggestions).toEqual([
          expect.objectContaining({
            taskId: oauth.id,
            issuePrNumber: 90,
            reason: LinkSuggestionReason.CONTENT,
            matchedTerms: ['GitHub', 'OAuth', '로그인', '흐름'],
            author: 'yujin',
            githubState: GithubLinkState.OPEN,
            status: LinkSuggestionStatus.PENDING,
          }),
        ]);
        // GitHub 호출은 늘지 않는다(이미 받은 PR 목록만 쓴다)
        expect(github.requestRepository).toHaveBeenCalledTimes(1);
      });

      it('표기 기반 추천의 근거 낱말은 빈 배열이다', async () => {
        const task = await createCuidTask('로그인');
        pulls.push(pull(91, { body: `Task: ${task.id}` }));

        await service.sync('project-1', 'user-1');

        expect(suggestions).toEqual([
          expect.objectContaining({ reason: LinkSuggestionReason.BODY, matchedTerms: [] }),
        ]);
      });

      it('닫힌·병합된 PR은 내용이 비슷해도 추천하지 않는다', async () => {
        await createCuidTask('GitHub OAuth 로그인 흐름 구현');
        pulls.push(pull(92, { title: OAUTH_TITLE, state: 'closed', merged_at: null }));
        pulls.push(pull(93, { title: OAUTH_TITLE, state: 'closed', merged_at: '2026-11-20T00:00:00Z' }));

        const result = await service.sync('project-1', 'user-1');

        expect(result.suggestedCount).toBe(0);
        expect(suggestions).toEqual([]);
      });

      it('Task 표기가 있으면 표기만 따르고 내용으로 다른 Task를 고르지 않는다', async () => {
        const named = await createCuidTask('배포');
        await createCuidTask('GitHub OAuth 로그인 흐름 구현');
        pulls.push(pull(94, { title: OAUTH_TITLE, body: `Task: ${named.id}` }));

        await service.sync('project-1', 'user-1');

        expect(suggestions).toEqual([
          expect.objectContaining({ taskId: named.id, issuePrNumber: 94, reason: LinkSuggestionReason.BODY }),
        ]);
      });

      it('표기한 id가 이 프로젝트 Task가 아니어도 내용으로 대신 추천하지 않는다', async () => {
        await createCuidTask('GitHub OAuth 로그인 흐름 구현');
        pulls.push(pull(95, { title: OAUTH_TITLE, body: 'Task: nosuchtask' }));

        await service.sync('project-1', 'user-1');

        expect(suggestions).toEqual([]);
      });

      it('이미 매핑된 PR은 내용이 비슷해도 추천하지 않는다', async () => {
        const oauth = await createCuidTask('GitHub OAuth 로그인 흐름 구현');
        const other = await createCuidTask('배포');
        link(other.id, 96, GithubLinkType.PR);
        pulls.push(pull(96, { title: OAUTH_TITLE }));

        const result = await service.sync('project-1', 'user-1');

        expect(result.suggestedCount).toBe(0);
        expect(suggestions).toEqual([]);
        expect(links).toEqual([expect.objectContaining({ taskId: other.id, issuePrNumber: 96 })]);
        expect(statusOf(oauth.id)).toBe(TaskStatus.NOT_STARTED);
      });

      it.each([LinkSuggestionStatus.DISMISSED, LinkSuggestionStatus.ACCEPTED])(
        '%s 처리한 내용 기반 추천은 다시 만들지 않고 그대로 둔다',
        async (status) => {
          await createCuidTask('GitHub OAuth 로그인 흐름 구현');
          pulls.push(pull(97, { title: OAUTH_TITLE }));
          await service.sync('project-1', 'user-1');
          suggestions[0].status = status;

          pulls[0] = pull(97, { title: `${OAUTH_TITLE} (v2)` });
          const result = await service.sync('project-1', 'user-1');

          expect(result.suggestedCount).toBe(0);
          expect(suggestions).toEqual([expect.objectContaining({ title: OAUTH_TITLE, status })]);
        },
      );

      it('확인 대기 중인 내용 추천에 나중에 Task 표기가 생기면 표기 기반 추천으로 바뀐다', async () => {
        const oauth = await createCuidTask('GitHub OAuth 로그인 흐름 구현');
        const named = await createCuidTask('배포');
        pulls.push(pull(98, { title: OAUTH_TITLE }));
        await service.sync('project-1', 'user-1');
        expect(suggestions[0]).toMatchObject({ taskId: oauth.id, reason: LinkSuggestionReason.CONTENT });

        pulls[0] = pull(98, { title: OAUTH_TITLE, body: `Task: ${named.id}` });
        const result = await service.sync('project-1', 'user-1');

        expect(result.suggestedCount).toBe(0);
        expect(suggestions).toEqual([
          expect.objectContaining({ taskId: named.id, reason: LinkSuggestionReason.BODY, matchedTerms: [] }),
        ]);
      });

      it('관련 없는 PR, 완료·상위 Task와만 비슷한 PR은 추천하지 않는다', async () => {
        const parent = await createCuidTask('회원 인증 및 프로젝트 관리');
        const child = await createTask('회원 탈퇴 처리', parent.id);
        const done = await createCuidTask('Discord 일일 요약 전송');
        markDone(done.id);
        pulls.push(pull(99, { title: 'chore: bump eslint to v9' }));
        pulls.push(pull(100, { title: 'feat: Discord 일일 요약 전송' }));
        pulls.push(pull(101, { title: '회원 인증 및 프로젝트 관리 정리' }));

        const result = await service.sync('project-1', 'user-1');

        expect(result.suggestedCount).toBe(0);
        expect(suggestions).toEqual([]);
        expect(child).toBeDefined();
      });

      it('비슷한 Task가 둘이면(애매하면) 추천하지 않는다', async () => {
        await createCuidTask('Dashboard 진행률 차트');
        await createCuidTask('팀원별 업무량 차트');
        pulls.push(pull(102, { title: 'fix: 차트 툴팁 위치' }));

        await service.sync('project-1', 'user-1');

        expect(suggestions).toEqual([]);
      });
    });
  });
});
