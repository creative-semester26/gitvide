import { HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import { AiRateLimiterService } from '../ai/ai-rate-limiter.service';
import { AiService } from '../ai/ai.service';
import {
  DOCUMENT_MAX_CHARS,
  ISSUE_MAX_COUNT,
  REPOSITORY_DOCUMENT_INSTRUCTIONS,
  REPOSITORY_TASK_INSTRUCTIONS,
} from '../ai/repository-task-draft';
import { ErrorCode } from '../common/constants/error-code';
import { GithubService } from '../github/github.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { UsersService } from '../users/users.service';
import { RepositoryTaskDraftsService } from './repository-task-drafts.service';

/**
 * 초안 생성 흐름 전체를 실제 서비스로 연결해 검증한다. 외부 호출(GitHub fetch, OpenAI)과 Prisma만 가짜로 바꾼다.
 * Prisma 가짜 객체에 쓰기 메서드를 모두 두고, 어떤 경우에도 호출되지 않는지 확인한다.
 */
jest.mock('openai', () => ({
  __esModule: true,
  default: jest.fn(),
}));

const REPO_API_URL = 'https://api.github.com/repos/creative-semester26/backend';
const README_MARKDOWN = '# GitVide\n\nGitHub 기반 진행도 자동화 Dashboard';

const jsonResponse = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

const readmeResponse = (markdown = README_MARKDOWN) =>
  jsonResponse({
    path: 'README.md',
    html_url: 'https://github.com/creative-semester26/backend/blob/main/README.md',
    encoding: 'base64',
    content: Buffer.from(markdown, 'utf8').toString('base64'),
  });

const githubIssue = (number: number, overrides: Record<string, unknown> = {}) => ({
  number,
  title: `Issue ${number}`,
  state: 'open',
  html_url: `https://github.com/creative-semester26/backend/issues/${number}`,
  body: `본문 ${number}`,
  labels: [],
  assignees: [],
  ...overrides,
});

const WRITE_METHODS = [
  'create',
  'createMany',
  'update',
  'updateMany',
  'upsert',
  'delete',
  'deleteMany',
] as const;

const writeMocks = () =>
  Object.fromEntries(WRITE_METHODS.map((method) => [method, jest.fn()])) as Record<
    (typeof WRITE_METHODS)[number],
    jest.Mock
  >;

const httpErrorOf = async (promise: Promise<unknown>) => {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(HttpException);
  const exception = error as HttpException;
  return {
    status: exception.getStatus(),
    errorCode: (exception.getResponse() as { errorCode?: string }).errorCode,
  };
};

describe('RepositoryTaskDraftsService', () => {
  const parseMock = jest.fn();
  let prisma: {
    project: { findUnique: jest.Mock } & ReturnType<typeof writeMocks>;
    task: ReturnType<typeof writeMocks>;
    githubLink: ReturnType<typeof writeMocks>;
    member: ReturnType<typeof writeMocks>;
    user: { findMany: jest.Mock } & ReturnType<typeof writeMocks>;
    $transaction: jest.Mock;
  };
  let projectRow: { ownerId: string; members: { role: string }[]; repositoryFullName: string | null } | null;
  let users: { getGithubAccessToken: jest.Mock };
  let fetchMock: jest.SpyInstance;
  let rateLimiter: AiRateLimiterService;
  let consumeSpy: jest.SpyInstance;
  let service: RepositoryTaskDraftsService;

  const ENV: Record<string, string> = {
    OPENAI_API_KEY: 'test-api-key',
    OPENAI_MODEL: 'test-model',
    AI_RATE_LIMIT_MAX: '5',
    AI_RATE_LIMIT_WINDOW_MS: '60000',
  };

  /** URL별 GitHub 응답. 기본값: README 있음, 열린 Issue 2개(+ PR 1개) */
  let githubRoutes: Record<string, () => Response>;

  const buildService = (env: Record<string, string> = ENV) => {
    const config = { get: (key: string) => env[key] } as ConfigService;
    const projectAccess = new ProjectAccessService(prisma as unknown as PrismaService);
    const github = new GithubService(
      prisma as unknown as PrismaService,
      projectAccess,
      users as unknown as UsersService,
    );
    rateLimiter = new AiRateLimiterService(config);
    consumeSpy = jest.spyOn(rateLimiter, 'consume');
    service = new RepositoryTaskDraftsService(github, new AiService(config), rateLimiter);
  };

  const expectNoDbWrites = () => {
    for (const model of [prisma.project, prisma.task, prisma.githubLink, prisma.member, prisma.user]) {
      for (const method of WRITE_METHODS) expect(model[method]).not.toHaveBeenCalled();
    }
    expect(prisma.$transaction).not.toHaveBeenCalled();
  };

  const requestedUrls = () => fetchMock.mock.calls.map(([url]) => (url as URL).toString());

  beforeEach(() => {
    jest.clearAllMocks();
    (OpenAI as unknown as jest.Mock).mockImplementation(() => ({ responses: { parse: parseMock } }));
    parseMock.mockResolvedValue({
      status: 'completed',
      output_parsed: {
        tasks: [
          {
            title: '인증 안정화',
            issueNumbers: [],
            children: [{ title: 'OAuth 콜백 state 검증', issueNumbers: [1], children: [] }],
          },
        ],
      },
    });

    projectRow = { ownerId: 'owner-1', members: [{ role: 'MEMBER' }], repositoryFullName: 'creative-semester26/backend' };
    prisma = {
      // requireMember(select ownerId·members)와 getRepositoryContext(select repositoryFullName)가 같은 메서드를 쓴다
      project: {
        findUnique: jest.fn(() => Promise.resolve(projectRow)),
        ...writeMocks(),
      },
      task: writeMocks(),
      githubLink: writeMocks(),
      member: writeMocks(),
      user: { findMany: jest.fn().mockResolvedValue([]), ...writeMocks() },
      $transaction: jest.fn(),
    };
    users = { getGithubAccessToken: jest.fn().mockResolvedValue('gho_member_token') };

    githubRoutes = {
      [`${REPO_API_URL}/readme`]: () => readmeResponse(),
      [`${REPO_API_URL}/issues?state=open&per_page=100`]: () =>
        jsonResponse([
          githubIssue(1, { labels: [{ name: 'bug' }] }),
          githubIssue(2, { body: null }),
          githubIssue(3, { pull_request: { url: `${REPO_API_URL}/pulls/3` } }),
        ]),
      [REPO_API_URL]: () => jsonResponse({ full_name: 'creative-semester26/backend' }),
    };
    fetchMock = jest.spyOn(global, 'fetch').mockImplementation((url) => {
      const route = githubRoutes[(url as URL).toString()];
      return Promise.resolve(route ? route() : jsonResponse({ message: 'Not Found' }, 404));
    });

    buildService();
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  it('README·열린 Issue로 초안을 만들어 돌려주고 DB에는 아무것도 저장하지 않는다', async () => {
    const draft = await service.createDraft('project-1', 'user-1');

    expect(draft).toEqual({
      repositoryFullName: 'creative-semester26/backend',
      readme: {
        path: 'README.md',
        htmlUrl: 'https://github.com/creative-semester26/backend/blob/main/README.md',
      },
      tasks: [
        {
          title: '인증 안정화',
          issueNumbers: [],
          children: [{ title: 'OAuth 콜백 state 검증', issueNumbers: [1], children: [] }],
        },
      ],
      issues: [
        {
          number: 1,
          title: 'Issue 1',
          htmlUrl: 'https://github.com/creative-semester26/backend/issues/1',
          labels: ['bug'],
          mapped: true,
        },
        {
          number: 2,
          title: 'Issue 2',
          htmlUrl: 'https://github.com/creative-semester26/backend/issues/2',
          labels: [],
          mapped: false,
        },
      ],
      source: {
        readmeIncluded: true,
        readmeTruncated: false,
        issueCount: 2,
        omittedIssueCount: 0,
        truncatedIssueBodyCount: 0,
      },
      adjustments: {
        invalidIssueNumbers: [],
        duplicateIssueNumbers: [],
        emptyTitleCount: 0,
        truncatedTitleCount: 0,
        depthLimitedCount: 0,
        droppedTaskCount: 0,
      },
    });

    expectNoDbWrites();
  });

  it('요청자의 GitHub 토큰으로 README·열린 Issue를 조회하고, PR은 AI 입력에서 뺀다', async () => {
    await service.createDraft('project-1', 'user-1');

    expect(users.getGithubAccessToken).toHaveBeenCalledWith('user-1');
    expect(requestedUrls().sort()).toEqual(
      [`${REPO_API_URL}/issues?state=open&per_page=100`, `${REPO_API_URL}/readme`].sort(),
    );
    for (const [, init] of fetchMock.mock.calls as [URL, RequestInit][]) {
      expect(init.headers).toMatchObject({ Authorization: 'Bearer gho_member_token' });
    }

    const aiInput = JSON.parse(parseMock.mock.calls[0][0].input);
    expect(aiInput.repository).toBe('creative-semester26/backend');
    expect(aiInput.readme.content).toBe(README_MARKDOWN);
    expect(aiInput.openIssues.map((issue: { number: number }) => issue.number)).toEqual([1, 2]);
    expect(aiInput.openIssues[1].body).toBe('');
  });

  it('AI 호출 제한은 요청자 기준으로 AI 호출 직전에 한 번 소비한다', async () => {
    await service.createDraft('project-1', 'user-1');

    expect(consumeSpy).toHaveBeenCalledTimes(1);
    expect(consumeSpy).toHaveBeenCalledWith('user-1');
    expect(consumeSpy.mock.invocationCallOrder[0]).toBeLessThan(parseMock.mock.invocationCallOrder[0]);
    expect(fetchMock.mock.invocationCallOrder.at(-1)).toBeLessThan(consumeSpy.mock.invocationCallOrder[0]);
  });

  it('README만 있어도 초안을 만든다', async () => {
    githubRoutes[`${REPO_API_URL}/issues?state=open&per_page=100`] = () => jsonResponse([]);
    parseMock.mockResolvedValue({
      status: 'completed',
      output_parsed: { tasks: [{ title: 'Dashboard 구현', issueNumbers: [], children: [] }] },
    });

    const draft = await service.createDraft('project-1', 'user-1');

    expect(draft.issues).toEqual([]);
    expect(draft.readme?.path).toBe('README.md');
  });

  it('README가 없어도(404, 저장소는 접근 가능) 열린 Issue만으로 초안을 만든다', async () => {
    githubRoutes[`${REPO_API_URL}/readme`] = () => jsonResponse({ message: 'Not Found' }, 404);

    const draft = await service.createDraft('project-1', 'user-1');

    expect(draft.readme).toBeNull();
    expect(draft.source.readmeIncluded).toBe(false);
    expect(JSON.parse(parseMock.mock.calls[0][0].input).readme).toBeNull();
  });

  it(`AI에 넘기지 않은 Issue(${ISSUE_MAX_COUNT}개 초과분)는 응답 issues에서 뺀다`, async () => {
    githubRoutes[`${REPO_API_URL}/issues?state=open&per_page=100`] = () =>
      jsonResponse(Array.from({ length: ISSUE_MAX_COUNT + 5 }, (_, index) => githubIssue(index + 1)));

    const draft = await service.createDraft('project-1', 'user-1');

    expect(draft.issues).toHaveLength(ISSUE_MAX_COUNT);
    expect(draft.source.omittedIssueCount).toBe(5);
    expect(draft.issues.filter((issue) => issue.mapped).map((issue) => issue.number)).toEqual([1]);
  });

  describe('분석할 자료가 없음', () => {
    it.each([
      ['README 없음 + 열린 Issue 없음', () => jsonResponse({ message: 'Not Found' }, 404), []],
      ['빈 README + 열린 Issue 없음', () => readmeResponse('   \n'), []],
      [
        'README 없음 + 열린 항목이 PR뿐',
        () => jsonResponse({ message: 'Not Found' }, 404),
        [githubIssue(3, { pull_request: {} })],
      ],
    ])('%s이면 400 VALIDATION_ERROR이고 AI 호출 제한·AI·DB를 쓰지 않는다', async (_, readme, issues) => {
      githubRoutes[`${REPO_API_URL}/readme`] = readme;
      githubRoutes[`${REPO_API_URL}/issues?state=open&per_page=100`] = () => jsonResponse(issues);

      await expect(httpErrorOf(service.createDraft('project-1', 'user-1'))).resolves.toEqual({
        status: 400,
        errorCode: ErrorCode.VALIDATION_ERROR,
      });
      expect(consumeSpy).not.toHaveBeenCalled();
      expect(parseMock).not.toHaveBeenCalled();
      expectNoDbWrites();
    });
  });

  describe('권한·저장소 확인', () => {
    it('프로젝트 멤버가 아니면 403 PROJECT_ACCESS_DENIED이고 GitHub·AI를 호출하지 않는다', async () => {
      projectRow = { ownerId: 'owner-1', members: [], repositoryFullName: 'creative-semester26/backend' };

      await expect(httpErrorOf(service.createDraft('project-1', 'outsider'))).resolves.toEqual({
        status: 403,
        errorCode: ErrorCode.PROJECT_ACCESS_DENIED,
      });
      expect(users.getGithubAccessToken).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(consumeSpy).not.toHaveBeenCalled();
      expect(parseMock).not.toHaveBeenCalled();
    });

    it('프로젝트 소유자는 Member row가 없어도 만들 수 있다(기존 requireMember 규칙)', async () => {
      projectRow = { ownerId: 'user-1', members: [], repositoryFullName: 'creative-semester26/backend' };

      await expect(service.createDraft('project-1', 'user-1')).resolves.toMatchObject({
        repositoryFullName: 'creative-semester26/backend',
      });
    });

    it('프로젝트가 없으면 404 PROJECT_NOT_FOUND다', async () => {
      projectRow = null;

      await expect(httpErrorOf(service.createDraft('missing', 'user-1'))).resolves.toEqual({
        status: 404,
        errorCode: ErrorCode.PROJECT_NOT_FOUND,
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('연결된 저장소가 없으면 404 NOT_FOUND이고 GitHub·AI를 호출하지 않는다', async () => {
      projectRow = { ownerId: 'owner-1', members: [{ role: 'MEMBER' }], repositoryFullName: null };

      await expect(httpErrorOf(service.createDraft('project-1', 'user-1'))).resolves.toEqual({
        status: 404,
        errorCode: ErrorCode.NOT_FOUND,
      });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(consumeSpy).not.toHaveBeenCalled();
      expect(parseMock).not.toHaveBeenCalled();
    });
  });

  describe('GitHub 오류', () => {
    it.each([
      {
        name: 'GitHub 토큰 만료(401)',
        response: () => jsonResponse({ message: 'Bad credentials' }, 401),
        expected: { status: 403, errorCode: ErrorCode.GITHUB_API_ERROR },
      },
      {
        name: 'rate limit(403 + remaining 0)',
        response: () =>
          jsonResponse({ message: 'API rate limit exceeded' }, 403, { 'X-RateLimit-Remaining': '0' }),
        expected: { status: 429, errorCode: ErrorCode.GITHUB_API_ERROR },
      },
      {
        name: 'GitHub 서버 오류(500)',
        response: () => jsonResponse({ message: 'Server Error' }, 500),
        expected: { status: 502, errorCode: ErrorCode.GITHUB_API_ERROR },
      },
    ])('$name → $expected.status $expected.errorCode, AI 호출 제한을 쓰지 않는다', async ({ response, expected }) => {
      githubRoutes[`${REPO_API_URL}/issues?state=open&per_page=100`] = response;

      await expect(httpErrorOf(service.createDraft('project-1', 'user-1'))).resolves.toEqual(expected);
      expect(consumeSpy).not.toHaveBeenCalled();
      expect(parseMock).not.toHaveBeenCalled();
    });

    it('README·저장소 모두 404이면(저장소 접근 불가) 404 GITHUB_API_ERROR다', async () => {
      githubRoutes = {
        [`${REPO_API_URL}/issues?state=open&per_page=100`]: () => jsonResponse([githubIssue(1)]),
      };

      await expect(httpErrorOf(service.createDraft('project-1', 'user-1'))).resolves.toEqual({
        status: 404,
        errorCode: ErrorCode.GITHUB_API_ERROR,
      });
      expect(consumeSpy).not.toHaveBeenCalled();
    });
  });

  describe('AI 호출 제한·AI 오류', () => {
    it('호출 제한을 넘으면 429 AI_RATE_LIMIT_EXCEEDED이고 AI를 호출하지 않는다', async () => {
      buildService({ ...ENV, AI_RATE_LIMIT_MAX: '1' });

      await service.createDraft('project-1', 'user-1');
      await expect(httpErrorOf(service.createDraft('project-1', 'user-1'))).resolves.toEqual({
        status: 429,
        errorCode: ErrorCode.AI_RATE_LIMIT_EXCEEDED,
      });
      expect(parseMock).toHaveBeenCalledTimes(1);
      expectNoDbWrites();
    });

    it('호출 제한은 사용자별로 따로 센다', async () => {
      buildService({ ...ENV, AI_RATE_LIMIT_MAX: '1' });

      await service.createDraft('project-1', 'user-1');
      await expect(service.createDraft('project-1', 'user-2')).resolves.toBeDefined();
    });

    it('AI 응답을 파싱할 수 없으면 기존 AI Task 생성과 같은 오류를 그대로 던지고 DB에는 쓰지 않는다', async () => {
      parseMock.mockResolvedValue({ status: 'completed', output_parsed: null });

      await expect(service.createDraft('project-1', 'user-1')).rejects.toThrow(
        'AI response could not be parsed as a Task Tree',
      );
      expectNoDbWrites();
    });
  });

  describe('선택 문서(documentPaths, 11회차 B)', () => {
    const ISSUES_URL = `${REPO_API_URL}/issues?state=open&per_page=100`;
    const contentsUrl = (path: string) => `${REPO_API_URL}/contents/${path}`;
    const fileResponse = (path: string, text = `${path} 내용`, overrides: Record<string, unknown> = {}) =>
      jsonResponse({
        type: 'file',
        path,
        size: Buffer.byteLength(text),
        html_url: `https://github.com/creative-semester26/backend/blob/main/${path}`,
        encoding: 'base64',
        content: Buffer.from(text, 'utf8').toString('base64'),
        ...overrides,
      });
    const addFile = (path: string, text?: string, overrides?: Record<string, unknown>) => {
      githubRoutes[contentsUrl(path)] = () => fileResponse(path, text, overrides);
    };
    const aiRequest = () => parseMock.mock.calls[0][0] as { input: string; instructions: string };

    it('documentPaths가 없거나 빈 배열이면 GitHub 호출·AI 입력·지시문·응답이 기존과 똑같다', async () => {
      const before = await service.createDraft('project-1', 'user-1');
      const beforeUrls = requestedUrls().sort();
      const beforeRequest = aiRequest();
      jest.clearAllMocks();

      const after = await service.createDraft('project-1', 'user-1', []);

      expect(after).toEqual(before);
      expect(after).not.toHaveProperty('documents');
      expect(after).not.toHaveProperty('skippedDocuments');
      expect(requestedUrls().sort()).toEqual(beforeUrls);
      expect(aiRequest().input).toBe(beforeRequest.input);
      expect(aiRequest().instructions).toBe(REPOSITORY_TASK_INSTRUCTIONS);
      expect(Object.keys(JSON.parse(aiRequest().input))).toEqual(['repository', 'readme', 'openIssues']);
    });

    it.each([1, 2, 3])('문서 %i개를 README·Issue와 함께 조회해 AI 입력에 넣고, 응답에 documents를 붙인다', async (count) => {
      const paths = ['docs/plan.md', 'notes/회의 1.txt', 'docs/api.md'].slice(0, count);
      for (const path of paths) addFile(path);
      githubRoutes[`${REPO_API_URL}/contents/notes/${encodeURIComponent('회의 1.txt')}`] = () =>
        fileResponse('notes/회의 1.txt');

      const draft = await service.createDraft('project-1', 'user-1', paths);

      const input = JSON.parse(aiRequest().input);
      expect(input.documents).toEqual(paths.map((path) => ({ path, content: `${path} 내용`, truncated: false })));
      expect(input.readme.content).toBe(README_MARKDOWN);
      expect(input.openIssues.map((issue: { number: number }) => issue.number)).toEqual([1, 2]);
      expect(aiRequest().instructions).toBe(`${REPOSITORY_TASK_INSTRUCTIONS} ${REPOSITORY_DOCUMENT_INSTRUCTIONS}`);
      expect(draft.documents).toEqual(
        paths.map((path) => ({
          path,
          htmlUrl: `https://github.com/creative-semester26/backend/blob/main/${path}`,
          truncated: false,
        })),
      );
      expect(draft.skippedDocuments).toEqual([]);
      // 기존 필드는 문서가 있어도 같은 의미로 그대로 있다
      expect(draft.readme?.path).toBe('README.md');
      expect(draft.source).toEqual({
        readmeIncluded: true,
        readmeTruncated: false,
        issueCount: 2,
        omittedIssueCount: 0,
        truncatedIssueBodyCount: 0,
      });
      expect(requestedUrls()).toHaveLength(2 + count);
      expectNoDbWrites();
    });

    it('AI 호출 제한은 문서가 있어도 GitHub 조회가 모두 끝난 뒤 한 번만 쓴다', async () => {
      addFile('docs/plan.md');
      addFile('docs/api.md');

      await service.createDraft('project-1', 'user-1', ['docs/plan.md', 'docs/api.md']);

      expect(consumeSpy).toHaveBeenCalledTimes(1);
      expect(parseMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.invocationCallOrder.at(-1)).toBeLessThan(consumeSpy.mock.invocationCallOrder[0]);
    });

    it('문서가 길면 잘라서 넣고 응답에 truncated로 알린다', async () => {
      addFile('docs/long.md', 'a'.repeat(DOCUMENT_MAX_CHARS + 10));

      const draft = await service.createDraft('project-1', 'user-1', ['docs/long.md']);

      expect(JSON.parse(aiRequest().input).documents[0].content).toHaveLength(DOCUMENT_MAX_CHARS);
      expect(draft.documents).toEqual([expect.objectContaining({ path: 'docs/long.md', truncated: true })]);
    });

    it('README와 같은 파일은 DUPLICATE_README로 건너뛰고, AI 입력·지시문은 문서가 없을 때와 같다', async () => {
      const baselineDraft = await service.createDraft('project-1', 'user-1');
      const baselineInput = aiRequest().input;
      jest.clearAllMocks();
      addFile('README.md', README_MARKDOWN);

      const draft = await service.createDraft('project-1', 'user-1', ['README.md']);

      expect(aiRequest().input).toBe(baselineInput);
      expect(aiRequest().instructions).toBe(REPOSITORY_TASK_INSTRUCTIONS);
      expect(draft).toEqual({
        ...baselineDraft,
        documents: [],
        skippedDocuments: [{ path: 'README.md', reason: 'DUPLICATE_README' }],
      });
    });

    it('개별 파일 문제(없음·폴더·200KB 초과·텍스트 아님·빈 내용)는 그 문서만 건너뛰고 나머지로 초안을 만든다', async () => {
      addFile('docs/ok.md');
      githubRoutes[contentsUrl('docs/folder.md')] = () => jsonResponse([{ type: 'file', path: 'docs/folder.md/a.md' }]);
      addFile('docs/big.md', 'x', { size: 300 * 1024 });
      // docs/missing.md는 route가 없어 404
      const draftWithMissing = await service.createDraft('project-1', 'user-1', [
        'docs/missing.md',
        'docs/ok.md',
        'docs/folder.md',
      ]);

      expect(draftWithMissing.documents?.map((doc) => doc.path)).toEqual(['docs/ok.md']);
      expect(draftWithMissing.skippedDocuments).toEqual([
        { path: 'docs/missing.md', reason: 'NOT_FOUND' },
        { path: 'docs/folder.md', reason: 'NOT_FILE' },
      ]);
      expect(JSON.parse(aiRequest().input).documents.map((doc: { path: string }) => doc.path)).toEqual(['docs/ok.md']);

      jest.clearAllMocks();
      githubRoutes[contentsUrl('docs/binary.txt')] = () =>
        jsonResponse({ type: 'file', path: 'docs/binary.txt', size: 4, encoding: 'base64', content: 'x9Gx2w==' });
      addFile('docs/blank.md', ' \n ');

      const draft = await service.createDraft('project-1', 'user-1', ['docs/big.md', 'docs/binary.txt', 'docs/blank.md']);

      expect(draft.documents).toEqual([]);
      expect(draft.skippedDocuments).toEqual([
        { path: 'docs/big.md', reason: 'TOO_LARGE' },
        { path: 'docs/binary.txt', reason: 'NOT_TEXT' },
        { path: 'docs/blank.md', reason: 'EMPTY' },
      ]);
      // 넣은 문서가 없으면 AI 입력·지시문은 문서 기능 이전과 같다
      expect(JSON.parse(aiRequest().input)).not.toHaveProperty('documents');
      expect(aiRequest().instructions).toBe(REPOSITORY_TASK_INSTRUCTIONS);
      expect(consumeSpy).toHaveBeenCalledTimes(1);
    });

    it.each([
      {
        name: 'GitHub 토큰 만료(401)',
        response: () => jsonResponse({ message: 'Bad credentials' }, 401),
        expected: { status: 403, errorCode: ErrorCode.GITHUB_API_ERROR },
      },
      {
        name: '저장소 접근 거부(403)',
        response: () => jsonResponse({ message: 'Forbidden' }, 403),
        expected: { status: 403, errorCode: ErrorCode.GITHUB_API_ERROR },
      },
      {
        name: 'rate limit(429)',
        response: () => jsonResponse({ message: 'Too Many Requests' }, 429),
        expected: { status: 429, errorCode: ErrorCode.GITHUB_API_ERROR },
      },
      {
        name: 'GitHub 서버 오류(500)',
        response: () => jsonResponse({ message: 'Server Error' }, 500),
        expected: { status: 502, errorCode: ErrorCode.GITHUB_API_ERROR },
      },
    ])('문서 조회에서 $name이면 건너뛰지 않고 기존 규칙대로 $expected.status, AI 호출 제한을 쓰지 않는다', async ({ response, expected }) => {
      addFile('docs/ok.md');
      githubRoutes[contentsUrl('docs/plan.md')] = response;

      await expect(
        httpErrorOf(service.createDraft('project-1', 'user-1', ['docs/ok.md', 'docs/plan.md'])),
      ).resolves.toEqual(expected);
      expect(consumeSpy).not.toHaveBeenCalled();
      expect(parseMock).not.toHaveBeenCalled();
      expectNoDbWrites();
    });

    it('README·열린 Issue가 없어도 읽은 문서가 있으면 초안을 만든다', async () => {
      githubRoutes[`${REPO_API_URL}/readme`] = () => jsonResponse({ message: 'Not Found' }, 404);
      githubRoutes[ISSUES_URL] = () => jsonResponse([]);
      addFile('docs/plan.md');
      parseMock.mockResolvedValue({
        status: 'completed',
        output_parsed: { tasks: [{ title: '기획 문서 기반 작업', issueNumbers: [], children: [] }] },
      });

      const draft = await service.createDraft('project-1', 'user-1', ['docs/plan.md']);

      expect(draft.readme).toBeNull();
      expect(draft.issues).toEqual([]);
      expect(draft.tasks).toEqual([{ title: '기획 문서 기반 작업', issueNumbers: [], children: [] }]);
      expect(draft.source).toMatchObject({ readmeIncluded: false, issueCount: 0 });
      expect(draft.documents?.map((doc) => doc.path)).toEqual(['docs/plan.md']);
      expect(consumeSpy).toHaveBeenCalledTimes(1);
    });

    it('README·열린 Issue가 없고 고른 문서도 모두 건너뛰면 기존 빈 저장소 오류(400)이고 AI 호출 제한을 쓰지 않는다', async () => {
      githubRoutes[`${REPO_API_URL}/readme`] = () => jsonResponse({ message: 'Not Found' }, 404);
      githubRoutes[ISSUES_URL] = () => jsonResponse([]);
      addFile('docs/blank.md', '   ');

      const error = await service.createDraft('project-1', 'user-1', ['docs/missing.md', 'docs/blank.md']).catch((e) => e);

      expect(error.getStatus()).toBe(400);
      expect(error.getResponse()).toEqual({
        errorCode: ErrorCode.VALIDATION_ERROR,
        message: '연결된 저장소에 README와 열린 Issue가 없어 Task Tree를 만들 수 없습니다.',
      });
      expect(consumeSpy).not.toHaveBeenCalled();
      expect(parseMock).not.toHaveBeenCalled();
    });

    it('권한이 없으면 문서도 조회하지 않는다', async () => {
      projectRow = { ownerId: 'owner-1', members: [], repositoryFullName: 'creative-semester26/backend' };

      await expect(httpErrorOf(service.createDraft('project-1', 'outsider', ['docs/plan.md']))).resolves.toEqual({
        status: 403,
        errorCode: ErrorCode.PROJECT_ACCESS_DENIED,
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('listDocuments (GET .../repository-task-drafts/documents, 11회차 B)', () => {
    const TREE_URL = `${REPO_API_URL}/git/trees/HEAD?recursive=1`;
    const blob = (path: string, size = 100) => ({ path, type: 'blob', size });

    it('요청자 토큰으로 트리와 README를 조회해 README로 쓰는 파일을 뺀 .md/.txt 목록을 준다', async () => {
      githubRoutes[TREE_URL] = () =>
        jsonResponse({
          truncated: false,
          tree: [blob('README.md'), blob('docs/plan.md'), blob('docs/README.md'), blob('src/main.ts')],
        });

      await expect(service.listDocuments('project-1', 'user-1')).resolves.toEqual({
        // 같은 깊이는 코드 단위 순(대문자가 먼저, 2단계 listRepositoryTextFiles 규칙)
        files: [
          { path: 'docs/README.md', size: 100 },
          { path: 'docs/plan.md', size: 100 },
        ],
        truncated: false,
        omittedFileCount: 0,
      });
      expect(requestedUrls().sort()).toEqual([TREE_URL, `${REPO_API_URL}/readme`].sort());
      for (const [, init] of fetchMock.mock.calls as [URL, RequestInit][]) {
        expect(init.headers).toMatchObject({ Authorization: 'Bearer gho_member_token' });
      }
      expect(consumeSpy).not.toHaveBeenCalled();
      expect(parseMock).not.toHaveBeenCalled();
      expectNoDbWrites();
    });

    it('README가 없으면 README.md 같은 파일도 그대로 두고, truncated·omittedFileCount를 전달한다', async () => {
      githubRoutes[`${REPO_API_URL}/readme`] = () => jsonResponse({ message: 'Not Found' }, 404);
      githubRoutes[TREE_URL] = () => jsonResponse({ truncated: true, tree: [blob('README.md')] });

      await expect(service.listDocuments('project-1', 'user-1')).resolves.toEqual({
        files: [{ path: 'README.md', size: 100 }],
        truncated: true,
        omittedFileCount: 0,
      });
    });

    it('프로젝트 멤버가 아니면 403이고 GitHub를 호출하지 않는다', async () => {
      projectRow = { ownerId: 'owner-1', members: [], repositoryFullName: 'creative-semester26/backend' };

      await expect(httpErrorOf(service.listDocuments('project-1', 'outsider'))).resolves.toEqual({
        status: 403,
        errorCode: ErrorCode.PROJECT_ACCESS_DENIED,
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('연결된 저장소가 없으면 404 NOT_FOUND이고 GitHub를 호출하지 않는다', async () => {
      projectRow = { ownerId: 'owner-1', members: [{ role: 'MEMBER' }], repositoryFullName: null };

      await expect(httpErrorOf(service.listDocuments('project-1', 'user-1'))).resolves.toEqual({
        status: 404,
        errorCode: ErrorCode.NOT_FOUND,
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('GitHub 오류는 기존 규칙(GITHUB_API_ERROR)을 따른다', async () => {
      githubRoutes[TREE_URL] = () => jsonResponse({ message: 'Bad credentials' }, 401);

      await expect(httpErrorOf(service.listDocuments('project-1', 'user-1'))).resolves.toEqual({
        status: 403,
        errorCode: ErrorCode.GITHUB_API_ERROR,
      });
    });
  });
});
