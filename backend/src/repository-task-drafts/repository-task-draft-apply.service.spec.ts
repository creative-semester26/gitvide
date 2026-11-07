import { HttpException } from '@nestjs/common';
import { GithubLinkState, Prisma, TaskStatus } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { GithubLinkService } from '../github-link/github-link.service';
import { GithubService } from '../github/github.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { TasksService } from '../tasks/tasks.service';
import { UsersService } from '../users/users.service';
import { RepositoryTaskDraftApplyService } from './repository-task-draft-apply.service';

/**
 * 초안 저장 흐름을 실제 서비스(TasksService.insertTaskTree, GithubLinkService, GithubService)로 연결해 검증한다.
 * 외부 호출(GitHub fetch)과 DB만 가짜다. 가짜 DB는 다음을 흉내 낸다.
 * - 트랜잭션: 사본에서 작업하고 콜백이 성공해야 커밋한다. 실패하면 사본을 버린다(롤백).
 * - Serializable: 트랜잭션 도중 다른 트랜잭션이 먼저 커밋했으면 커밋 시점에 P2034를 던진다.
 * - 수정·삭제 메서드는 두지 않는다. 기존 Task·GithubLink를 고치려 하면 TypeError로 테스트가 실패한다.
 */

type TaskRow = {
  id: string;
  projectId: string;
  parentId: string | null;
  assigneeId: string | null;
  title: string;
  status: TaskStatus;
  progressRate: number;
  createdAt: Date;
  updatedAt: Date;
};
type LinkRow = {
  id: string;
  projectId: string;
  taskId: string | null;
  issuePrNumber: number;
  type: string;
  state: string;
  lastSyncedAt: Date | null;
};

const serializationFailure = () =>
  new Prisma.PrismaClientKnownRequestError('write conflict', { code: 'P2034', clientVersion: 'test' });

/** 다른 비동기 작업이 끼어들 수 있게 한 번 양보한다(동시 요청 재현용) */
const yieldToOthers = () => new Promise((resolve) => setImmediate(resolve));

const createFakeDb = () => {
  const committed = { tasks: [] as TaskRow[], links: [] as LinkRow[] };
  let version = 0;
  let sequence = 0;
  const hooks: { beforeCreateMany?: () => void | Promise<void> } = {};
  const transactionCalls: unknown[][] = [];
  const injectedTransactionErrors: unknown[] = [];

  const clientFor = (state: { tasks: TaskRow[]; links: LinkRow[] }) => ({
    task: {
      count: jest.fn(async ({ where }: { where: { projectId: string } }) =>
        state.tasks.filter((task) => task.projectId === where.projectId).length,
      ),
      create: jest.fn(async ({ data }: { data: Partial<TaskRow> }) => {
        await yieldToOthers();
        sequence += 1;
        const task: TaskRow = {
          id: `task-${sequence}`,
          parentId: null,
          assigneeId: null,
          status: TaskStatus.NOT_STARTED,
          progressRate: 0,
          createdAt: new Date(Date.UTC(2026, 10, 8, 0, 0, 0, sequence)),
          updatedAt: new Date(Date.UTC(2026, 10, 8, 0, 0, 0, sequence)),
          ...(data as Pick<TaskRow, 'projectId' | 'title'>),
        };
        state.tasks.push(task);
        return { ...task };
      }),
    },
    githubLink: {
      findMany: jest.fn(
        async ({
          where,
        }: {
          where: { projectId: string; type: string; issuePrNumber: { in: number[] } };
        }) =>
          state.links
            .filter(
              (link) =>
                link.projectId === where.projectId &&
                link.type === where.type &&
                where.issuePrNumber.in.includes(link.issuePrNumber),
            )
            .sort((a, b) => a.issuePrNumber - b.issuePrNumber)
            .map(({ issuePrNumber, taskId }) => ({ issuePrNumber, taskId })),
      ),
      createMany: jest.fn(async ({ data }: { data: Omit<LinkRow, 'id'>[] }) => {
        await hooks.beforeCreateMany?.();
        for (const row of data) {
          sequence += 1;
          state.links.push({ id: `link-${sequence}`, ...row });
        }
        return { count: data.length };
      }),
    },
  });

  const prisma = {
    ...clientFor(committed),
    // GithubService.getRepositoryContext가 연결 저장소를 읽는다
    project: {
      findUnique: jest.fn().mockResolvedValue({ repositoryFullName: 'creative-semester26/backend' }),
    },
    $transaction: jest.fn(async (callback: (tx: unknown) => Promise<unknown>, options?: unknown) => {
      transactionCalls.push([callback, options]);
      if (injectedTransactionErrors.length > 0) throw injectedTransactionErrors.shift();

      const startVersion = version;
      const working = {
        tasks: committed.tasks.map((task) => ({ ...task })),
        links: committed.links.map((link) => ({ ...link })),
      };
      const result = await callback(clientFor(working));
      if (version !== startVersion) throw serializationFailure();

      committed.tasks.splice(0, committed.tasks.length, ...working.tasks);
      committed.links.splice(0, committed.links.length, ...working.links);
      version += 1;
      return result;
    }),
  };

  return { prisma, committed, hooks, transactionCalls, injectedTransactionErrors };
};

const REPO_API_URL = 'https://api.github.com/repos/creative-semester26/backend';

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const githubIssue = (number: number, overrides: Record<string, unknown> = {}) => ({
  number,
  title: `Issue ${number}`,
  state: 'open',
  html_url: `https://github.com/creative-semester26/backend/issues/${number}`,
  assignees: [],
  repository_url: REPO_API_URL,
  ...overrides,
});

const httpErrorOf = async (promise: Promise<unknown>) => {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(HttpException);
  const exception = error as HttpException;
  return {
    status: exception.getStatus(),
    errorCode: (exception.getResponse() as { errorCode?: string }).errorCode,
  };
};

const draftBody = (overrides: Record<string, unknown> = {}) => ({
  repositoryFullName: 'creative-semester26/backend',
  tasks: [
    {
      title: '인증 기능',
      issueNumbers: [],
      children: [
        { title: 'OAuth 콜백 구현', issueNumbers: [12], children: [] },
        { title: 'JWT 발급', issueNumbers: [15, 20], children: [] },
      ],
    },
    { title: '배포 문서', issueNumbers: [], children: [] },
  ],
  ...overrides,
});

describe('RepositoryTaskDraftApplyService', () => {
  let db: ReturnType<typeof createFakeDb>;
  let projectAccess: { requireMember: jest.Mock };
  let users: { getGithubAccessToken: jest.Mock };
  let fetchMock: jest.SpyInstance;
  let githubRoutes: Record<string, () => Response>;
  let service: RepositoryTaskDraftApplyService;

  const issueUrl = (number: number) => `${REPO_API_URL}/issues/${number}`;
  const requestedUrls = () => fetchMock.mock.calls.map(([url]) => (url as URL).toString());

  beforeEach(() => {
    db = createFakeDb();
    projectAccess = { requireMember: jest.fn().mockResolvedValue('MEMBER') };
    users = { getGithubAccessToken: jest.fn().mockResolvedValue('gho_member_token') };
    githubRoutes = {
      [issueUrl(12)]: () => jsonResponse(githubIssue(12)),
      [issueUrl(15)]: () => jsonResponse(githubIssue(15)),
      [issueUrl(20)]: () => jsonResponse(githubIssue(20, { state: 'closed' })),
      [REPO_API_URL]: () => jsonResponse({ full_name: 'creative-semester26/backend' }),
    };
    fetchMock = jest.spyOn(global, 'fetch').mockImplementation((url) => {
      const route = githubRoutes[(url as URL).toString()];
      return Promise.resolve(route ? route() : jsonResponse({ message: 'Not Found' }, 404));
    });

    const prisma = db.prisma as unknown as PrismaService;
    const access = projectAccess as unknown as ProjectAccessService;
    const github = new GithubService(prisma, access, users as unknown as UsersService);
    service = new RepositoryTaskDraftApplyService(
      prisma,
      github,
      new GithubLinkService(prisma, access, github),
      new TasksService(prisma, access),
    );
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  describe('정상 저장', () => {
    it('빈 프로젝트에 Task Tree와 Issue 매핑을 함께 저장하고 생성된 id가 붙은 트리를 돌려준다', async () => {
      const result = await service.apply('project-1', draftBody(), 'user-1');

      expect(result).toEqual({
        createdTaskCount: 4,
        createdLinkCount: 3,
        tasks: [
          {
            id: 'task-1',
            title: '인증 기능',
            issueNumbers: [],
            children: [
              { id: 'task-2', title: 'OAuth 콜백 구현', issueNumbers: [12], children: [] },
              { id: 'task-3', title: 'JWT 발급', issueNumbers: [15, 20], children: [] },
            ],
          },
          { id: 'task-4', title: '배포 문서', issueNumbers: [], children: [] },
        ],
      });
      expect(db.committed.tasks).toHaveLength(4);
      expect(db.committed.links).toHaveLength(3);
    });

    it('부모·자식 관계와 생성 순서(부모 → 자식, 형제는 요청 순서)를 유지하고 기본 상태로 저장한다', async () => {
      await service.apply('project-1', draftBody(), 'user-1');

      const byTitle = Object.fromEntries(db.committed.tasks.map((task) => [task.title, task]));
      expect(db.committed.tasks.map((task) => task.title)).toEqual([
        '인증 기능',
        'OAuth 콜백 구현',
        'JWT 발급',
        '배포 문서',
      ]);
      expect(byTitle['인증 기능'].parentId).toBeNull();
      expect(byTitle['OAuth 콜백 구현'].parentId).toBe(byTitle['인증 기능'].id);
      expect(byTitle['JWT 발급'].parentId).toBe(byTitle['인증 기능'].id);
      expect(byTitle['배포 문서'].parentId).toBeNull();
      // GET /projects/:projectId/tasks는 createdAt → id 순으로 정렬하므로 생성 순서가 곧 형제 순서다
      const createdAt = db.committed.tasks.map((task) => task.createdAt.getTime());
      expect([...createdAt].sort((a, b) => a - b)).toEqual(createdAt);
      for (const task of db.committed.tasks) {
        expect(task).toMatchObject({
          projectId: 'project-1',
          status: TaskStatus.NOT_STARTED,
          progressRate: 0,
          assigneeId: null,
        });
      }
    });

    it('Issue 번호를 그 노드로 생성된 Task id에 정확히 연결하고, GitHub 상태·등록 시각을 저장한다', async () => {
      const result = await service.apply('project-1', draftBody(), 'user-1');

      const [auth] = result.tasks;
      const [oauth, jwt] = auth.children;
      expect(
        db.committed.links.map(({ taskId, issuePrNumber, type, state, projectId }) => ({
          taskId,
          issuePrNumber,
          type,
          state,
          projectId,
        })),
      ).toEqual([
        { taskId: oauth.id, issuePrNumber: 12, type: 'ISSUE', state: GithubLinkState.OPEN, projectId: 'project-1' },
        { taskId: jwt.id, issuePrNumber: 15, type: 'ISSUE', state: GithubLinkState.OPEN, projectId: 'project-1' },
        // 닫힌 Issue도 매핑 등록 API와 같이 허용하고 CLOSED로 저장한다
        { taskId: jwt.id, issuePrNumber: 20, type: 'ISSUE', state: GithubLinkState.CLOSED, projectId: 'project-1' },
      ]);
      expect(db.committed.links.every((link) => link.lastSyncedAt instanceof Date)).toBe(true);
    });

    it('Issue마다 요청자 토큰으로 GET /repos/{owner}/{repo}/issues/{number}를 확인한다', async () => {
      await service.apply('project-1', draftBody(), 'user-1');

      expect(projectAccess.requireMember).toHaveBeenCalledWith('project-1', 'user-1');
      expect(requestedUrls().sort()).toEqual([issueUrl(12), issueUrl(15), issueUrl(20)].sort());
      for (const [, init] of fetchMock.mock.calls as [URL, RequestInit][]) {
        expect(init.headers).toMatchObject({ Authorization: 'Bearer gho_member_token' });
      }
    });

    it('Serializable 격리 수준과 늘린 timeout으로 트랜잭션을 한 번 연다', async () => {
      await service.apply('project-1', draftBody(), 'user-1');

      expect(db.transactionCalls).toHaveLength(1);
      expect(db.transactionCalls[0][1]).toEqual({
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 10_000,
        timeout: 20_000,
      });
    });

    it('Issue 연결이 하나도 없는 초안도 저장한다(GitHub 호출 없음)', async () => {
      const result = await service.apply(
        'project-1',
        draftBody({ tasks: [{ title: '작업', issueNumbers: [], children: [] }] }),
        'user-1',
      );

      expect(result).toMatchObject({ createdTaskCount: 1, createdLinkCount: 0 });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(db.committed.links).toEqual([]);
    });

    it('저장소 이름은 대소문자만 다르면 같은 저장소로 본다', async () => {
      await expect(
        service.apply('project-1', draftBody({ repositoryFullName: 'Creative-Semester26/Backend' }), 'user-1'),
      ).resolves.toMatchObject({ createdTaskCount: 4 });
    });
  });

  describe('기존 Task·중복 저장', () => {
    it('이미 Task가 있는 프로젝트는 409 TASK_TREE_NOT_EMPTY이고 GitHub 호출·저장을 하지 않는다', async () => {
      db.committed.tasks.push({
        id: 'existing-1',
        projectId: 'project-1',
        parentId: null,
        assigneeId: null,
        title: '기존 작업',
        status: TaskStatus.IN_PROGRESS,
        progressRate: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const before = JSON.stringify(db.committed);

      await expect(httpErrorOf(service.apply('project-1', draftBody(), 'user-1'))).resolves.toEqual({
        status: 409,
        errorCode: ErrorCode.TASK_TREE_NOT_EMPTY,
      });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(db.transactionCalls).toHaveLength(0);
      expect(JSON.stringify(db.committed)).toBe(before);
    });

    it('다른 프로젝트의 Task는 영향을 주지 않는다', async () => {
      db.committed.tasks.push({
        id: 'other-project-task',
        projectId: 'project-2',
        parentId: null,
        assigneeId: null,
        title: '다른 프로젝트',
        status: TaskStatus.NOT_STARTED,
        progressRate: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      await expect(service.apply('project-1', draftBody(), 'user-1')).resolves.toMatchObject({
        createdTaskCount: 4,
      });
    });

    it('같은 저장 요청을 다시 보내면 두 번째는 409 TASK_TREE_NOT_EMPTY이고 Task·매핑이 늘지 않는다', async () => {
      await service.apply('project-1', draftBody(), 'user-1');
      const afterFirst = JSON.stringify(db.committed);

      await expect(httpErrorOf(service.apply('project-1', draftBody(), 'user-1'))).resolves.toEqual({
        status: 409,
        errorCode: ErrorCode.TASK_TREE_NOT_EMPTY,
      });
      expect(JSON.stringify(db.committed)).toBe(afterFirst);
    });

    it('동시에 들어온 두 저장 요청은 하나만 저장되고, 다른 하나는 직렬화 충돌 재시도 후 409로 끝난다', async () => {
      const results = await Promise.allSettled([
        service.apply('project-1', draftBody(), 'user-1'),
        service.apply('project-1', draftBody(), 'user-2'),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0].reason as HttpException).getResponse()).toMatchObject({
        errorCode: ErrorCode.TASK_TREE_NOT_EMPTY,
      });
      // 두 트랜잭션이 겹쳐 실행되어 늦게 커밋한 쪽이 P2034로 다시 시도했다
      expect(db.transactionCalls).toHaveLength(3);
      expect(db.committed.tasks).toHaveLength(4);
      expect(db.committed.links).toHaveLength(3);
    });

    it('직렬화 충돌(P2034)이 나면 다시 시도해 저장한다', async () => {
      db.injectedTransactionErrors.push(serializationFailure());

      await expect(service.apply('project-1', draftBody(), 'user-1')).resolves.toMatchObject({
        createdTaskCount: 4,
      });
      expect(db.transactionCalls).toHaveLength(2);
      // GitHub 확인은 트랜잭션 밖에서 한 번만 한다
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('직렬화 충돌이 3번 연속이면 멈추고 아무것도 저장하지 않는다', async () => {
      db.injectedTransactionErrors.push(serializationFailure(), serializationFailure(), serializationFailure());

      await expect(service.apply('project-1', draftBody(), 'user-1')).rejects.toMatchObject({
        code: 'P2034',
      });
      expect(db.transactionCalls).toHaveLength(3);
      expect(db.committed.tasks).toEqual([]);
    });

    it('직렬화 충돌이 아닌 DB 오류는 다시 시도하지 않는다', async () => {
      db.injectedTransactionErrors.push(new Error('connection lost'));

      await expect(service.apply('project-1', draftBody(), 'user-1')).rejects.toThrow('connection lost');
      expect(db.transactionCalls).toHaveLength(1);
    });
  });

  describe('Issue 검증', () => {
    it('존재하지 않는 Issue 번호는 404 GITHUB_ITEM_NOT_FOUND이고 아무것도 저장하지 않는다', async () => {
      const body = draftBody({ tasks: [{ title: '작업', issueNumbers: [12, 999], children: [] }] });

      await expect(httpErrorOf(service.apply('project-1', body, 'user-1'))).resolves.toEqual({
        status: 404,
        errorCode: ErrorCode.GITHUB_ITEM_NOT_FOUND,
      });
      expect(db.transactionCalls).toHaveLength(0);
      expect(db.committed.tasks).toEqual([]);
    });

    it('초안 생성 뒤 PR이 된 번호(Issues API가 pull_request를 돌려줌)는 404 GITHUB_ITEM_NOT_FOUND다', async () => {
      githubRoutes[issueUrl(12)] = () =>
        jsonResponse(githubIssue(12, { pull_request: { url: `${REPO_API_URL}/pulls/12` } }));

      await expect(httpErrorOf(service.apply('project-1', draftBody(), 'user-1'))).resolves.toEqual({
        status: 404,
        errorCode: ErrorCode.GITHUB_ITEM_NOT_FOUND,
      });
      expect(db.committed.tasks).toEqual([]);
    });

    it('다른 저장소로 옮겨진 Issue는 404 GITHUB_ITEM_NOT_FOUND다', async () => {
      githubRoutes[issueUrl(12)] = () =>
        jsonResponse(githubIssue(12, { repository_url: 'https://api.github.com/repos/someone/elsewhere' }));

      await expect(httpErrorOf(service.apply('project-1', draftBody(), 'user-1'))).resolves.toEqual({
        status: 404,
        errorCode: ErrorCode.GITHUB_ITEM_NOT_FOUND,
      });
    });

    it('초안 생성 뒤 삭제된 Issue(410)는 404 GITHUB_ITEM_NOT_FOUND다', async () => {
      githubRoutes[issueUrl(15)] = () => jsonResponse({ message: 'This issue was deleted' }, 410);

      await expect(httpErrorOf(service.apply('project-1', draftBody(), 'user-1'))).resolves.toEqual({
        status: 404,
        errorCode: ErrorCode.GITHUB_ITEM_NOT_FOUND,
      });
    });

    it('GitHub 토큰 만료는 기존 규칙대로 403 GITHUB_API_ERROR이고 저장하지 않는다', async () => {
      githubRoutes[issueUrl(12)] = () => jsonResponse({ message: 'Bad credentials' }, 401);

      await expect(httpErrorOf(service.apply('project-1', draftBody(), 'user-1'))).resolves.toEqual({
        status: 403,
        errorCode: ErrorCode.GITHUB_API_ERROR,
      });
      expect(db.committed.tasks).toEqual([]);
    });

    it('요청 안에서 같은 Issue를 두 Task에 연결하면 400 VALIDATION_ERROR이고 DB·GitHub를 쓰지 않는다', async () => {
      const body = draftBody({
        tasks: [
          { title: 'A', issueNumbers: [12], children: [] },
          { title: 'B', issueNumbers: [12], children: [] },
        ],
      });

      await expect(httpErrorOf(service.apply('project-1', body, 'user-1'))).resolves.toEqual({
        status: 400,
        errorCode: ErrorCode.VALIDATION_ERROR,
      });
      expect(projectAccess.requireMember).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('이미 GithubLink로 등록된 Issue(Task가 지워진 프로젝트 단위 매핑 포함)는 409 LINK_ALREADY_EXISTS이고 기존 매핑을 바꾸지 않는다', async () => {
      const existing: LinkRow = {
        id: 'link-old',
        projectId: 'project-1',
        taskId: null,
        issuePrNumber: 15,
        type: 'ISSUE',
        state: 'OPEN',
        lastSyncedAt: null,
      };
      db.committed.links.push({ ...existing });

      await expect(httpErrorOf(service.apply('project-1', draftBody(), 'user-1'))).resolves.toEqual({
        status: 409,
        errorCode: ErrorCode.LINK_ALREADY_EXISTS,
      });
      // GitHub 호출 전에 걸러 호출 한도를 아낀다
      expect(fetchMock).not.toHaveBeenCalled();
      expect(db.committed.links).toEqual([existing]);
      expect(db.committed.tasks).toEqual([]);
    });

    it('GitHub 확인 중에 다른 요청이 같은 Issue를 매핑하면 트랜잭션 안의 재확인에서 409로 막고 Task도 저장하지 않는다', async () => {
      githubRoutes[issueUrl(20)] = () => {
        db.committed.links.push({
          id: 'link-raced',
          projectId: 'project-1',
          taskId: 'task-elsewhere',
          issuePrNumber: 20,
          type: 'ISSUE',
          state: 'OPEN',
          lastSyncedAt: null,
        });
        return jsonResponse(githubIssue(20));
      };

      await expect(httpErrorOf(service.apply('project-1', draftBody(), 'user-1'))).resolves.toEqual({
        status: 409,
        errorCode: ErrorCode.LINK_ALREADY_EXISTS,
      });
      expect(db.committed.tasks).toEqual([]);
      expect(db.committed.links.map((link) => link.id)).toEqual(['link-raced']);
    });

    it('PR 매핑으로 같은 번호가 있어도 Issue 매핑 중복으로 보지 않는다(유형별 중복 규칙 유지)', async () => {
      db.committed.links.push({
        id: 'pr-link',
        projectId: 'project-1',
        taskId: null,
        issuePrNumber: 12,
        type: 'PR',
        state: 'MERGED',
        lastSyncedAt: null,
      });

      await expect(service.apply('project-1', draftBody(), 'user-1')).resolves.toMatchObject({
        createdLinkCount: 3,
      });
    });
  });

  describe('롤백', () => {
    it('Task 저장 뒤 매핑 저장이 실패하면 Task도 남지 않는다', async () => {
      db.hooks.beforeCreateMany = () => {
        throw new Error('insert failed');
      };

      await expect(service.apply('project-1', draftBody(), 'user-1')).rejects.toThrow('insert failed');
      expect(db.committed.tasks).toEqual([]);
      expect(db.committed.links).toEqual([]);
    });
  });

  describe('권한·저장소', () => {
    it('프로젝트 멤버가 아니면 403 PROJECT_ACCESS_DENIED이고 DB·GitHub를 쓰지 않는다', async () => {
      projectAccess.requireMember.mockRejectedValue(
        new HttpException({ errorCode: ErrorCode.PROJECT_ACCESS_DENIED, message: '권한 없음' }, 403),
      );

      await expect(httpErrorOf(service.apply('project-1', draftBody(), 'outsider'))).resolves.toEqual({
        status: 403,
        errorCode: ErrorCode.PROJECT_ACCESS_DENIED,
      });
      expect(users.getGithubAccessToken).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(db.transactionCalls).toHaveLength(0);
    });

    it('연결된 저장소가 없으면 404 NOT_FOUND다', async () => {
      db.prisma.project.findUnique.mockResolvedValue({ repositoryFullName: null });

      await expect(httpErrorOf(service.apply('project-1', draftBody(), 'user-1'))).resolves.toEqual({
        status: 404,
        errorCode: ErrorCode.NOT_FOUND,
      });
      expect(db.transactionCalls).toHaveLength(0);
    });

    it('초안 생성 뒤 다른 저장소로 연결이 바뀌었으면 409 REPOSITORY_MISMATCH이고 GitHub·DB를 쓰지 않는다', async () => {
      db.prisma.project.findUnique.mockResolvedValue({ repositoryFullName: 'creative-semester26/frontend' });

      await expect(httpErrorOf(service.apply('project-1', draftBody(), 'user-1'))).resolves.toEqual({
        status: 409,
        errorCode: ErrorCode.REPOSITORY_MISMATCH,
      });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(db.transactionCalls).toHaveLength(0);
    });
  });
});
