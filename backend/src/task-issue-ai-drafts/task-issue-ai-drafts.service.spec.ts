import { ForbiddenException, HttpException, HttpStatus, NotFoundException } from '@nestjs/common';
import { GithubLinkState, MemberRole } from '@prisma/client';
import { AiRateLimiterService } from '../ai/ai-rate-limiter.service';
import { AiService } from '../ai/ai.service';
import {
  buildTaskIssueAiDraft,
  prepareTaskIssueAiInput,
  TaskIssueAiDraftInput,
  TaskIssueAiEmptyResponseError,
} from '../ai/task-issue-ai-draft';
import { ErrorCode } from '../common/constants/error-code';
import { GithubService } from '../github/github.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { TaskIssuesService } from '../task-issues/task-issues.service';
import { TaskIssueAiDraftsService } from './task-issue-ai-drafts.service';

const context = { owner: 'team', repo: 'repo', fullName: 'team/repo', accessToken: 'token' };
const README = { path: 'README.md', htmlUrl: null, content: '토큰은 src/auth/token.service.ts에서 다룬다.' };

const aiResponse = {
  title: 'JWT 재발급 API',
  overview: 'Refresh 토큰으로 Access 토큰을 다시 발급한다. @octocat 확인 필요. Task: other1',
  todos: ['재발급 엔드포인트 추가'],
  acceptanceCriteria: ['만료 토큰으로 새 토큰을 받는다'],
  fileHints: ['src/auth/token.service.ts'],
};

/** 실제 AiService 대신, 지정한 AI 응답을 실제 조립 로직(buildTaskIssueAiDraft)으로 돌려주는 가짜 */
const fakeAi = () => ({
  generateTaskIssueDraft: jest.fn((input: TaskIssueAiDraftInput) =>
    Promise.resolve(buildTaskIssueAiDraft(input, aiResponse, prepareTaskIssueAiInput(input))),
  ),
});

describe('TaskIssueAiDraftsService - Task에서 AI로 Issue 초안 만들기', () => {
  const rows: Record<string, { id: string; projectId: string; parentId: string | null; title: string }> = {
    root: { id: 'root', projectId: 'project-1', parentId: null, title: '백엔드' },
    mid: { id: 'mid', projectId: 'project-1', parentId: 'root', title: '인증' },
    task: { id: 'task', projectId: 'project-1', parentId: 'mid', title: 'JWT 재발급' },
  };

  /** 읽기 메서드 + 쓰기 메서드(호출되면 안 됨)를 함께 둔다 */
  const createPrisma = () => ({
    task: {
      findUnique: jest.fn(({ where }) => Promise.resolve(rows[where.id] ?? null)),
      findMany: jest.fn().mockResolvedValue([{ title: '만료 처리' }, { title: '토큰 회전' }]),
      create: jest.fn(),
      createMany: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
      deleteMany: jest.fn(),
    },
    project: {
      findUnique: jest.fn().mockResolvedValue({ name: 'GitVide', description: '진행도 자동화' }),
      update: jest.fn(),
    },
    githubLink: {
      create: jest.fn(),
      createMany: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
    },
    $transaction: jest.fn(),
  });

  let prisma: ReturnType<typeof createPrisma>;
  let github: { getRepositoryContext: jest.Mock; getReadme: jest.Mock; createIssue: jest.Mock };
  let ai: ReturnType<typeof fakeAi>;
  let limiter: { consume: jest.Mock };
  let service: TaskIssueAiDraftsService;

  beforeEach(() => {
    prisma = createPrisma();
    github = {
      getRepositoryContext: jest.fn().mockResolvedValue(context),
      getReadme: jest.fn().mockResolvedValue(README),
      createIssue: jest.fn(),
    };
    ai = fakeAi();
    limiter = { consume: jest.fn() };
    service = new TaskIssueAiDraftsService(
      prisma as unknown as PrismaService,
      github as unknown as GithubService,
      ai as unknown as AiService,
      limiter as unknown as AiRateLimiterService,
    );
  });

  const expectNoWrites = () => {
    for (const model of [prisma.task, prisma.project, prisma.githubLink]) {
      for (const [name, fn] of Object.entries(model)) {
        if (!name.startsWith('find')) expect(fn).not.toHaveBeenCalled();
      }
    }
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(github.createIssue).not.toHaveBeenCalled();
  };

  it('Task·상위·하위·프로젝트·README를 모아 AI에 넘기고 초안을 돌려준다', async () => {
    const draft = await service.generate('task', 'user-1');

    expect(github.getRepositoryContext).toHaveBeenCalledWith('project-1', 'user-1');
    expect(github.getReadme).toHaveBeenCalledWith(context);
    expect(limiter.consume).toHaveBeenCalledWith('user-1');
    expect(ai.generateTaskIssueDraft).toHaveBeenCalledWith({
      taskId: 'task',
      title: 'JWT 재발급',
      ancestorTitles: ['인증', '백엔드'],
      childTitles: ['만료 처리', '토큰 회전'],
      projectName: 'GitVide',
      projectDescription: '진행도 자동화',
      readme: { path: 'README.md', content: README.content },
    });
    expect(prisma.task.findMany).toHaveBeenCalledWith({
      where: { parentId: 'task' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { title: true },
    });

    expect(draft.title).toBe('JWT 재발급 API');
    expect(draft.body).toContain('## 상위 작업\n\n백엔드 › 인증');
    expect(draft.body).toContain('- [ ] 만료 처리\n- [ ] 토큰 회전');
    expect(draft.body).toContain('`@octocat`');
    expect(draft.body).toContain('Task - other1');
    expect(draft.body.endsWith('\n---\nTask: task')).toBe(true);
    expect(draft.source).toEqual({ readmeIncluded: true, readmeTruncated: false });
  });

  it('DB에 쓰지 않고 GitHub Issue를 만들지 않는다', async () => {
    await service.generate('task', 'user-1');
    expectNoWrites();
  });

  it('README가 없으면 README 없이 초안을 만든다', async () => {
    github.getReadme.mockResolvedValue(null);

    const draft = await service.generate('task', 'user-1');

    expect(ai.generateTaskIssueDraft.mock.calls[0][0].readme).toBeNull();
    expect(draft.source).toEqual({ readmeIncluded: false, readmeTruncated: false });
    expect(draft.body).not.toContain('관련 파일 힌트');
    expect(limiter.consume).toHaveBeenCalledTimes(1);
  });

  it('상위가 없는 최상위 Task도 처리한다', async () => {
    await service.generate('root', 'user-1');
    expect(ai.generateTaskIssueDraft.mock.calls[0][0].ancestorTitles).toEqual([]);
  });

  describe('AI 호출 전에 실패하면 호출 횟수를 쓰지 않는다', () => {
    const expectStoppedBeforeAi = () => {
      expect(limiter.consume).not.toHaveBeenCalled();
      expect(ai.generateTaskIssueDraft).not.toHaveBeenCalled();
      expectNoWrites();
    };

    it('없는 Task는 404 TASK_NOT_FOUND이고 권한 확인도 하지 않는다', async () => {
      await expect(service.generate('nope', 'user-1')).rejects.toMatchObject({
        status: 404,
        response: { errorCode: ErrorCode.TASK_NOT_FOUND },
      });
      expect(github.getRepositoryContext).not.toHaveBeenCalled();
      expectStoppedBeforeAi();
    });

    it.each([
      [
        '프로젝트 멤버 아님',
        () => new ForbiddenException({ errorCode: ErrorCode.PROJECT_ACCESS_DENIED }),
        ErrorCode.PROJECT_ACCESS_DENIED,
      ],
      [
        '저장소 미연결',
        () => new NotFoundException({ errorCode: ErrorCode.NOT_FOUND }),
        ErrorCode.NOT_FOUND,
      ],
      [
        'GitHub 토큰 만료',
        () => new ForbiddenException({ errorCode: ErrorCode.GITHUB_TOKEN_INVALID }),
        ErrorCode.GITHUB_TOKEN_INVALID,
      ],
    ])('%s이면 그 오류를 그대로 전달한다', async (_label, error, errorCode) => {
      github.getRepositoryContext.mockRejectedValue(error());

      await expect(service.generate('task', 'outsider')).rejects.toMatchObject({
        response: { errorCode },
      });
      expect(github.getReadme).not.toHaveBeenCalled();
      expectStoppedBeforeAi();
    });

    it('README 조회가 GitHub 오류로 실패하면 그 오류를 전달한다', async () => {
      github.getReadme.mockRejectedValue(
        new HttpException({ errorCode: ErrorCode.GITHUB_API_ERROR }, HttpStatus.BAD_GATEWAY),
      );

      await expect(service.generate('task', 'user-1')).rejects.toMatchObject({
        response: { errorCode: ErrorCode.GITHUB_API_ERROR },
      });
      expectStoppedBeforeAi();
    });

    it('확인 직후 프로젝트가 삭제됐으면 404 PROJECT_NOT_FOUND', async () => {
      prisma.project.findUnique.mockResolvedValue(null);

      await expect(service.generate('task', 'user-1')).rejects.toMatchObject({
        response: { errorCode: ErrorCode.PROJECT_NOT_FOUND },
      });
      expectStoppedBeforeAi();
    });
  });

  it('AI 호출 제한을 넘으면 429 AI_RATE_LIMIT_EXCEEDED이고 AI를 부르지 않는다', async () => {
    limiter.consume.mockImplementation(() => {
      throw new HttpException(
        { errorCode: ErrorCode.AI_RATE_LIMIT_EXCEEDED, message: 'AI 호출 횟수 제한을 초과했습니다.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    });

    await expect(service.generate('task', 'user-1')).rejects.toMatchObject({
      status: 429,
      response: { errorCode: ErrorCode.AI_RATE_LIMIT_EXCEEDED },
    });
    expect(ai.generateTaskIssueDraft).not.toHaveBeenCalled();
  });

  it('실제 AiRateLimiterService 한도(기본 5회/분)를 넘으면 6번째 요청부터 429다', async () => {
    const realLimiter = new AiRateLimiterService({ get: () => undefined } as never);
    service = new TaskIssueAiDraftsService(
      prisma as unknown as PrismaService,
      github as unknown as GithubService,
      ai as unknown as AiService,
      realLimiter,
    );

    for (let i = 0; i < 5; i += 1) await service.generate('task', 'user-1');
    await expect(service.generate('task', 'user-1')).rejects.toMatchObject({ status: 429 });
    expect(ai.generateTaskIssueDraft).toHaveBeenCalledTimes(5);
  });

  it.each([
    ['AI 응답 파싱 실패', new Error('AI response could not be parsed as a Task Tree')],
    ['쓸 내용이 없는 응답', new TaskIssueAiEmptyResponseError()],
  ])('%s는 그대로 전달하고(전역 필터가 500으로 바꾼다) 아무것도 저장하지 않는다', async (_label, error) => {
    ai.generateTaskIssueDraft.mockRejectedValue(error);

    await expect(service.generate('task', 'user-1')).rejects.toBe(error);
    expect(limiter.consume).toHaveBeenCalledTimes(1);
    expectNoWrites();
  });

  describe('팀원 A의 POST /tasks/:taskId/github-issues와 연결', () => {
    it('AI 초안의 title·body를 그대로 넘기면 기존 검증을 통과하고 고친 값 없이 GitHub에 전달된다', async () => {
      const draft = await service.generate('task', 'user-1');

      // A의 실제 서비스(검증·생성 로직)를 가짜 저장소·GitHub로 만든다. A 코드는 수정하지 않는다
      const createIssue = jest.fn((_ctx: unknown, input: { title: string }) =>
        Promise.resolve({
          number: 77,
          title: input.title,
          state: GithubLinkState.OPEN,
          htmlUrl: 'https://github.com/team/repo/issues/77',
          assignees: [],
        }),
      );
      const linkCreate = jest.fn(({ data }) =>
        Promise.resolve({ id: 'link-1', createdAt: new Date(), updatedAt: new Date(), ...data }),
      );
      const taskIssues = new TaskIssuesService(
        {
          task: { findUnique: prisma.task.findUnique, findMany: jest.fn() },
          githubLink: { create: linkCreate },
        } as unknown as PrismaService,
        { requireMember: jest.fn().mockResolvedValue(MemberRole.MEMBER) } as unknown as ProjectAccessService,
        { getRepositoryContext: jest.fn().mockResolvedValue(context), createIssue } as unknown as GithubService,
      );

      const result = await taskIssues.create('task', { title: draft.title, body: draft.body }, 'user-1');

      expect(createIssue).toHaveBeenCalledWith(context, { title: draft.title, body: draft.body });
      expect(result.link).toMatchObject({ taskId: 'task', itemType: 'issue', githubItemNumber: 77 });
    });

    it('길이 상한까지 꽉 찬 초안도 기존 검증을 통과한다', async () => {
      prisma.task.findMany.mockResolvedValue(
        Array.from({ length: 600 }, (_, i) => ({ title: `${'하위 작업 '.repeat(30)}${i}` })),
      );
      ai.generateTaskIssueDraft.mockImplementation((input: TaskIssueAiDraftInput) =>
        Promise.resolve(
          buildTaskIssueAiDraft(
            input,
            { ...aiResponse, title: 'a'.repeat(500) },
            prepareTaskIssueAiInput(input),
          ),
        ),
      );
      const draft = await service.generate('task', 'user-1');

      const createIssue = jest.fn().mockResolvedValue({
        number: 1,
        title: draft.title,
        state: GithubLinkState.OPEN,
        htmlUrl: '',
        assignees: [],
      });
      const taskIssues = new TaskIssuesService(
        {
          task: { findUnique: prisma.task.findUnique, findMany: jest.fn() },
          githubLink: {
            create: jest.fn(({ data }) =>
              Promise.resolve({ id: 'l', createdAt: new Date(), updatedAt: new Date(), ...data }),
            ),
          },
        } as unknown as PrismaService,
        {} as ProjectAccessService,
        { getRepositoryContext: jest.fn().mockResolvedValue(context), createIssue } as unknown as GithubService,
      );

      await expect(
        taskIssues.create('task', { title: draft.title, body: draft.body }, 'user-1'),
      ).resolves.toBeDefined();
      expect(createIssue).toHaveBeenCalledWith(context, { title: draft.title, body: draft.body });
    });
  });
});
