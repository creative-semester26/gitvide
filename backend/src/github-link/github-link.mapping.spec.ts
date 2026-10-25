import { ForbiddenException, HttpException, NotFoundException } from '@nestjs/common';
import { GithubLink, GithubLinkState, GithubLinkType, MemberRole, Prisma } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { GithubService } from '../github/github.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { GithubLinkService } from './github-link.service';

const linkFixture = (overrides: Partial<GithubLink> = {}): GithubLink =>
  ({
    id: 'link-1',
    projectId: 'project-1',
    taskId: 'task-1',
    issuePrNumber: 12,
    type: 'ISSUE',
    state: 'OPEN',
    lastSyncedAt: new Date('2026-10-25T01:00:00Z'),
    createdAt: new Date('2026-10-25T01:00:00Z'),
    updatedAt: new Date('2026-10-25T01:00:00Z'),
    ...overrides,
  }) as GithubLink;

const repositoryContext = {
  owner: 'creative-semester26',
  repo: 'backend',
  fullName: 'creative-semester26/backend',
  accessToken: 'gho_secret',
};

const serializationFailure = () =>
  new Prisma.PrismaClientKnownRequestError('write conflict', {
    code: 'P2034',
    clientVersion: 'test',
  });

/** 발생한 HttpException의 상태 코드와 errorCode만 뽑아 비교한다 */
const httpErrorOf = async (promise: Promise<unknown>) => {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(HttpException);
  const exception = error as HttpException;
  return {
    status: exception.getStatus(),
    errorCode: (exception.getResponse() as { errorCode?: string }).errorCode,
  };
};

describe('GithubLinkService 매핑 API', () => {
  let prisma: {
    project: { findUnique: jest.Mock };
    task: { findUnique: jest.Mock };
    githubLink: {
      findFirst: jest.Mock;
      create: jest.Mock;
      findMany: jest.Mock;
      deleteMany: jest.Mock;
    };
    $transaction: jest.Mock;
  };
  let projectAccess: { requireMember: jest.Mock };
  let github: { getRepositoryContext: jest.Mock; getRepositoryItemState: jest.Mock };
  let service: GithubLinkService;

  beforeEach(() => {
    prisma = {
      project: { findUnique: jest.fn().mockResolvedValue({ id: 'project-1' }) },
      task: {
        findUnique: jest.fn().mockResolvedValue({ id: 'task-1', projectId: 'project-1' }),
      },
      githubLink: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(({ data }) =>
          Promise.resolve(
            linkFixture({ id: 'link-new', ...data, createdAt: data.lastSyncedAt }),
          ),
        ),
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      // 인터랙티브 트랜잭션은 같은 가짜 클라이언트로 콜백을 실행한다
      $transaction: jest.fn((fn: (tx: unknown) => unknown) => fn(prisma)),
    };
    projectAccess = { requireMember: jest.fn().mockResolvedValue(MemberRole.MEMBER) };
    github = {
      getRepositoryContext: jest.fn().mockResolvedValue(repositoryContext),
      getRepositoryItemState: jest.fn().mockResolvedValue(GithubLinkState.OPEN),
    };

    service = new GithubLinkService(
      prisma as unknown as PrismaService,
      projectAccess as unknown as ProjectAccessService,
      github as unknown as GithubService,
    );
  });

  describe('linkTask (POST /tasks/:taskId/github-links)', () => {
    it('Task와 Issue를 매핑하고 GitHub에서 확인한 상태·등록 시각을 저장한다', async () => {
      const result = await service.linkTask(
        'task-1',
        { itemType: 'issue', githubItemNumber: 12 },
        'user-1',
      );

      expect(github.getRepositoryContext).toHaveBeenCalledWith('project-1', 'user-1');
      expect(github.getRepositoryItemState).toHaveBeenCalledWith(
        repositoryContext,
        GithubLinkType.ISSUE,
        12,
      );

      const { data } = prisma.githubLink.create.mock.calls[0][0];
      expect(data).toEqual({
        projectId: 'project-1',
        taskId: 'task-1',
        issuePrNumber: 12,
        type: GithubLinkType.ISSUE,
        state: GithubLinkState.OPEN,
        lastSyncedAt: expect.any(Date),
      });

      expect(result).toEqual({
        id: 'link-new',
        projectId: 'project-1',
        taskId: 'task-1',
        itemType: 'issue',
        githubItemNumber: 12,
        githubState: 'OPEN',
        lastSyncedAt: (data.lastSyncedAt as Date).toISOString(),
      });
    });

    it('PR도 같은 방식으로 매핑하며 GitHub 상태(MERGED)를 그대로 저장한다', async () => {
      github.getRepositoryItemState.mockResolvedValue(GithubLinkState.MERGED);

      const result = await service.linkTask(
        'task-1',
        { itemType: 'pr', githubItemNumber: 34 },
        'user-1',
      );

      expect(github.getRepositoryItemState).toHaveBeenCalledWith(
        repositoryContext,
        GithubLinkType.PR,
        34,
      );
      expect(result).toMatchObject({ itemType: 'pr', githubItemNumber: 34, githubState: 'MERGED' });
    });

    it('중복 확인과 저장을 Serializable 트랜잭션에서 처리한다', async () => {
      await service.linkTask('task-1', { itemType: 'issue', githubItemNumber: 12 }, 'user-1');

      expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    });

    it.each([
      { name: '본문 없음', body: undefined },
      { name: 'itemType 누락', body: { githubItemNumber: 12 } },
      { name: '대문자 itemType', body: { itemType: 'ISSUE', githubItemNumber: 12 } },
      { name: '정의되지 않은 itemType', body: { itemType: 'commit', githubItemNumber: 12 } },
      { name: 'prototype 속성 이름', body: { itemType: 'toString', githubItemNumber: 12 } },
      { name: '번호 누락', body: { itemType: 'issue' } },
      { name: '문자열 번호', body: { itemType: 'issue', githubItemNumber: '12' } },
      { name: '0', body: { itemType: 'issue', githubItemNumber: 0 } },
      { name: '음수', body: { itemType: 'pr', githubItemNumber: -1 } },
      { name: '소수', body: { itemType: 'pr', githubItemNumber: 1.5 } },
      { name: 'integer 컬럼 범위 초과', body: { itemType: 'pr', githubItemNumber: 2 ** 31 } },
    ])('$name이면 DB·GitHub 조회 없이 400 VALIDATION_ERROR다', async ({ body }) => {
      await expect(httpErrorOf(service.linkTask('task-1', body, 'user-1'))).resolves.toEqual({
        status: 400,
        errorCode: ErrorCode.VALIDATION_ERROR,
      });

      expect(prisma.task.findUnique).not.toHaveBeenCalled();
      expect(github.getRepositoryContext).not.toHaveBeenCalled();
      expect(prisma.githubLink.create).not.toHaveBeenCalled();
    });

    it('존재하지 않는 Task는 404 TASK_NOT_FOUND이며 권한·GitHub 확인을 하지 않는다', async () => {
      prisma.task.findUnique.mockResolvedValue(null);

      await expect(
        httpErrorOf(
          service.linkTask('missing-task', { itemType: 'issue', githubItemNumber: 12 }, 'user-1'),
        ),
      ).resolves.toEqual({ status: 404, errorCode: ErrorCode.TASK_NOT_FOUND });

      expect(github.getRepositoryContext).not.toHaveBeenCalled();
      expect(prisma.githubLink.create).not.toHaveBeenCalled();
    });

    it('Task가 속한 프로젝트 기준으로 권한을 확인한다(경로에 projectId가 없으므로)', async () => {
      prisma.task.findUnique.mockResolvedValue({ id: 'task-9', projectId: 'project-9' });

      await service.linkTask('task-9', { itemType: 'issue', githubItemNumber: 12 }, 'user-2');

      expect(github.getRepositoryContext).toHaveBeenCalledWith('project-9', 'user-2');
      expect(prisma.githubLink.create.mock.calls[0][0].data).toMatchObject({
        projectId: 'project-9',
        taskId: 'task-9',
      });
    });

    it('프로젝트 멤버가 아니면 403 PROJECT_ACCESS_DENIED이며 중복 확인·GitHub 조회·저장을 하지 않는다', async () => {
      github.getRepositoryContext.mockRejectedValue(
        new ForbiddenException({ errorCode: ErrorCode.PROJECT_ACCESS_DENIED, message: '권한 없음' }),
      );

      await expect(
        httpErrorOf(
          service.linkTask('task-1', { itemType: 'issue', githubItemNumber: 12 }, 'outsider'),
        ),
      ).resolves.toEqual({ status: 403, errorCode: ErrorCode.PROJECT_ACCESS_DENIED });

      expect(prisma.githubLink.findFirst).not.toHaveBeenCalled();
      expect(github.getRepositoryItemState).not.toHaveBeenCalled();
      expect(prisma.githubLink.create).not.toHaveBeenCalled();
    });

    it('프로젝트에 저장소가 연결되어 있지 않으면 404 NOT_FOUND이며 저장하지 않는다', async () => {
      github.getRepositoryContext.mockRejectedValue(
        new NotFoundException({ errorCode: ErrorCode.NOT_FOUND, message: '저장소 없음' }),
      );

      await expect(
        httpErrorOf(service.linkTask('task-1', { itemType: 'pr', githubItemNumber: 34 }, 'user-1')),
      ).resolves.toEqual({ status: 404, errorCode: ErrorCode.NOT_FOUND });

      expect(prisma.githubLink.create).not.toHaveBeenCalled();
    });

    it('같은 Issue가 이미 다른 Task에 매핑되어 있으면 GitHub 호출 없이 409 LINK_ALREADY_EXISTS다', async () => {
      prisma.githubLink.findFirst.mockResolvedValue({ taskId: 'task-2' });

      await expect(
        httpErrorOf(service.linkTask('task-1', { itemType: 'issue', githubItemNumber: 12 }, 'user-1')),
      ).resolves.toEqual({ status: 409, errorCode: ErrorCode.LINK_ALREADY_EXISTS });

      expect(prisma.githubLink.findFirst).toHaveBeenCalledWith({
        where: { projectId: 'project-1', type: GithubLinkType.ISSUE, issuePrNumber: 12 },
        select: { taskId: true },
      });
      expect(github.getRepositoryItemState).not.toHaveBeenCalled();
      expect(prisma.githubLink.create).not.toHaveBeenCalled();
    });

    it('Task가 삭제되어 남은 프로젝트 단위 매핑과도 중복으로 본다', async () => {
      prisma.githubLink.findFirst.mockResolvedValue({ taskId: null });

      await expect(
        httpErrorOf(service.linkTask('task-1', { itemType: 'pr', githubItemNumber: 34 }, 'user-1')),
      ).resolves.toEqual({ status: 409, errorCode: ErrorCode.LINK_ALREADY_EXISTS });
    });

    it('GitHub 확인 사이에 같은 매핑이 먼저 저장되면 트랜잭션 안에서 409로 막는다', async () => {
      prisma.githubLink.findFirst
        .mockResolvedValueOnce(null) // GitHub 호출 전 사전 확인
        .mockResolvedValueOnce({ taskId: 'task-2' }); // 트랜잭션 안 재확인

      await expect(
        httpErrorOf(service.linkTask('task-1', { itemType: 'issue', githubItemNumber: 12 }, 'user-1')),
      ).resolves.toEqual({ status: 409, errorCode: ErrorCode.LINK_ALREADY_EXISTS });

      expect(github.getRepositoryItemState).toHaveBeenCalled();
      expect(prisma.githubLink.create).not.toHaveBeenCalled();
    });

    it('동시 요청으로 직렬화 충돌(P2034)이 나면 다시 시도한다', async () => {
      prisma.$transaction
        .mockRejectedValueOnce(serializationFailure())
        .mockImplementationOnce((fn: (tx: unknown) => unknown) => fn(prisma));

      await expect(
        service.linkTask('task-1', { itemType: 'issue', githubItemNumber: 12 }, 'user-1'),
      ).resolves.toMatchObject({ id: 'link-new' });

      expect(prisma.$transaction).toHaveBeenCalledTimes(2);
      expect(github.getRepositoryItemState).toHaveBeenCalledTimes(1);
    });

    it('직렬화 충돌이 3번 이어지면 더 시도하지 않고 오류를 그대로 던진다', async () => {
      prisma.$transaction.mockRejectedValue(serializationFailure());

      await expect(
        service.linkTask('task-1', { itemType: 'issue', githubItemNumber: 12 }, 'user-1'),
      ).rejects.toBeInstanceOf(Prisma.PrismaClientKnownRequestError);

      expect(prisma.$transaction).toHaveBeenCalledTimes(3);
    });

    it('직렬화 충돌이 아닌 DB 오류는 재시도하지 않는다', async () => {
      prisma.$transaction.mockRejectedValue(new Error('connection lost'));

      await expect(
        service.linkTask('task-1', { itemType: 'issue', githubItemNumber: 12 }, 'user-1'),
      ).rejects.toThrow('connection lost');

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });

    it.each([
      { errorCode: ErrorCode.GITHUB_ITEM_NOT_FOUND, status: 404 },
      { errorCode: ErrorCode.GITHUB_API_ERROR, status: 429 },
      { errorCode: ErrorCode.GITHUB_API_ERROR, status: 502 },
    ])('GitHub 확인이 $status $errorCode로 실패하면 그대로 전달하고 저장하지 않는다', async ({ errorCode, status }) => {
      github.getRepositoryItemState.mockRejectedValue(
        new HttpException({ errorCode, message: 'GitHub 실패' }, status),
      );

      await expect(
        httpErrorOf(service.linkTask('task-1', { itemType: 'pr', githubItemNumber: 999 }, 'user-1')),
      ).resolves.toEqual({ status, errorCode });

      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.githubLink.create).not.toHaveBeenCalled();
    });
  });

  describe('listTaskLinks (GET /tasks/:taskId/github-links)', () => {
    it('Task 소속 프로젝트의 멤버인지 확인하고 Task 매핑을 응답 형태로 돌려준다', async () => {
      prisma.githubLink.findMany.mockResolvedValue([
        linkFixture(),
        linkFixture({ id: 'link-2', type: 'PR', issuePrNumber: 34, state: 'MERGED' }),
      ]);

      const result = await service.listTaskLinks('task-1', 'user-1');

      expect(projectAccess.requireMember).toHaveBeenCalledWith('project-1', 'user-1');
      expect(prisma.githubLink.findMany).toHaveBeenCalledWith({
        where: { projectId: 'project-1', taskId: 'task-1' },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      expect(result).toEqual([
        {
          id: 'link-1',
          projectId: 'project-1',
          taskId: 'task-1',
          itemType: 'issue',
          githubItemNumber: 12,
          githubState: 'OPEN',
          lastSyncedAt: '2026-10-25T01:00:00.000Z',
        },
        expect.objectContaining({ id: 'link-2', itemType: 'pr', githubState: 'MERGED' }),
      ]);
    });

    it('존재하지 않는 Task는 404 TASK_NOT_FOUND이며 권한 확인·조회를 하지 않는다', async () => {
      prisma.task.findUnique.mockResolvedValue(null);

      await expect(httpErrorOf(service.listTaskLinks('missing-task', 'user-1'))).resolves.toEqual({
        status: 404,
        errorCode: ErrorCode.TASK_NOT_FOUND,
      });
      expect(projectAccess.requireMember).not.toHaveBeenCalled();
      expect(prisma.githubLink.findMany).not.toHaveBeenCalled();
    });

    it('프로젝트 멤버가 아니면 매핑을 조회하지 않는다', async () => {
      projectAccess.requireMember.mockRejectedValue(
        new ForbiddenException({ errorCode: ErrorCode.PROJECT_ACCESS_DENIED, message: '권한 없음' }),
      );

      await expect(httpErrorOf(service.listTaskLinks('task-1', 'outsider'))).resolves.toEqual({
        status: 403,
        errorCode: ErrorCode.PROJECT_ACCESS_DENIED,
      });
      expect(prisma.githubLink.findMany).not.toHaveBeenCalled();
    });
  });

  describe('listProjectLinks (GET /projects/:projectId/github-links)', () => {
    it('프로젝트 전체 매핑을 돌려주며 Task가 삭제된 매핑(taskId null)과 동기화 전 매핑도 포함한다', async () => {
      prisma.githubLink.findMany.mockResolvedValue([
        linkFixture(),
        linkFixture({ id: 'link-old', taskId: null, lastSyncedAt: null }),
      ]);

      const result = await service.listProjectLinks('project-1', 'user-1');

      expect(projectAccess.requireMember).toHaveBeenCalledWith('project-1', 'user-1');
      expect(result).toEqual([
        expect.objectContaining({ id: 'link-1', taskId: 'task-1' }),
        expect.objectContaining({ id: 'link-old', taskId: null, lastSyncedAt: null }),
      ]);
    });

    it('매핑이 없으면 빈 배열이다', async () => {
      await expect(service.listProjectLinks('project-1', 'user-1')).resolves.toEqual([]);
    });

    it('프로젝트 멤버가 아니면 매핑을 조회하지 않는다', async () => {
      projectAccess.requireMember.mockRejectedValue(
        new ForbiddenException({ errorCode: ErrorCode.PROJECT_ACCESS_DENIED, message: '권한 없음' }),
      );

      await expect(httpErrorOf(service.listProjectLinks('project-1', 'outsider'))).resolves.toEqual({
        status: 403,
        errorCode: ErrorCode.PROJECT_ACCESS_DENIED,
      });
      expect(prisma.githubLink.findMany).not.toHaveBeenCalled();
    });
  });

  describe('unlink (DELETE /projects/:projectId/github-links/:linkId)', () => {
    it('프로젝트에 속한 매핑만 조건부로 삭제하고 null을 돌려준다', async () => {
      await expect(service.unlink('project-1', 'link-1', 'user-1')).resolves.toBeNull();

      expect(projectAccess.requireMember).toHaveBeenCalledWith('project-1', 'user-1');
      expect(prisma.githubLink.deleteMany).toHaveBeenCalledWith({
        where: { id: 'link-1', projectId: 'project-1' },
      });
    });

    it('없거나 다른 프로젝트의 매핑이면 404 LINK_NOT_FOUND다', async () => {
      prisma.githubLink.deleteMany.mockResolvedValue({ count: 0 });

      await expect(httpErrorOf(service.unlink('project-1', 'link-x', 'user-1'))).resolves.toEqual({
        status: 404,
        errorCode: ErrorCode.LINK_NOT_FOUND,
      });
    });

    it('프로젝트 멤버가 아니면 삭제하지 않는다', async () => {
      projectAccess.requireMember.mockRejectedValue(
        new ForbiddenException({ errorCode: ErrorCode.PROJECT_ACCESS_DENIED, message: '권한 없음' }),
      );

      await expect(httpErrorOf(service.unlink('project-1', 'link-1', 'outsider'))).resolves.toEqual({
        status: 403,
        errorCode: ErrorCode.PROJECT_ACCESS_DENIED,
      });
      expect(prisma.githubLink.deleteMany).not.toHaveBeenCalled();
    });
  });
});
