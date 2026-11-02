import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { GithubLinkState, GithubLinkType, MemberRole, TaskStatus } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { GithubService } from '../github/github.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { createFakeTaskPrisma } from '../tasks/fixtures/fake-task-prisma';
import { TasksService } from '../tasks/tasks.service';
import { SyncsService } from './syncs.service';

const context = { owner: 'team', repo: 'repo', fullName: 'team/repo', accessToken: 'token' };

describe('SyncsService - 수동 GitHub 동기화', () => {
  let prisma: ReturnType<typeof createFakeTaskPrisma>;
  let tasksService: TasksService;
  let github: { getRepositoryContext: jest.Mock; getRepositoryItemState: jest.Mock };
  let service: SyncsService;
  let links: Array<{
    id: string;
    projectId: string;
    taskId: string | null;
    issuePrNumber: number;
    type: GithubLinkType;
    state: GithubLinkState;
    lastSyncedAt: Date | null;
  }>;
  /** GitHub의 현재 상태. 키는 `${type}#${number}` */
  let remote: Map<string, GithubLinkState | 'missing'>;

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
    prisma.githubLink.findMany = jest.fn(({ where }) =>
      Promise.resolve(links.filter((item) => item.projectId === where.projectId).map((item) => ({ ...item }))),
    );
    prisma.githubLink.update = jest.fn(({ where, data }) => {
      const item = links.find((candidate) => candidate.id === where.id)!;
      Object.assign(item, data);
      return Promise.resolve({ ...item });
    });
    prisma.project.update = jest.fn().mockResolvedValue({});

    const access = {
      requireMember: jest.fn().mockResolvedValue(MemberRole.MEMBER),
      requireAdmin: jest.fn().mockResolvedValue(MemberRole.ADMIN),
    };
    tasksService = new TasksService(prisma as PrismaService, access as unknown as ProjectAccessService);

    github = {
      getRepositoryContext: jest.fn().mockResolvedValue(context),
      getRepositoryItemState: jest.fn((_ctx, type: GithubLinkType, number: number) => {
        const state = remote.get(`${type}#${number}`) ?? GithubLinkState.OPEN;
        if (state === 'missing') {
          return Promise.reject(
            new NotFoundException({ errorCode: ErrorCode.GITHUB_ITEM_NOT_FOUND, message: '없음' }),
          );
        }
        return Promise.resolve(state);
      }),
    };
    service = new SyncsService(
      prisma as PrismaService,
      github as unknown as GithubService,
      tasksService,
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
    github.getRepositoryItemState.mockRejectedValue(
      new ForbiddenException({ errorCode: ErrorCode.GITHUB_TOKEN_INVALID }),
    );

    await expect(service.sync('project-1', 'user-1')).rejects.toMatchObject({
      response: { errorCode: ErrorCode.GITHUB_TOKEN_INVALID },
    });
    expect(prisma.githubLink.update).not.toHaveBeenCalled();
    expect(prisma.project.update).not.toHaveBeenCalled();
  });

  it('권한·저장소 확인에서 실패하면 GitHub를 호출하지 않는다', async () => {
    github.getRepositoryContext.mockRejectedValue(
      new ForbiddenException({ errorCode: ErrorCode.PROJECT_ACCESS_DENIED }),
    );

    await expect(service.sync('project-1', 'outsider')).rejects.toMatchObject({
      response: { errorCode: ErrorCode.PROJECT_ACCESS_DENIED },
    });
    expect(github.getRepositoryItemState).not.toHaveBeenCalled();
  });
});
