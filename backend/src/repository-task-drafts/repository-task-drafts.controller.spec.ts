import {
  BadRequestException,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  INestApplication,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ErrorCode } from '../common/constants/error-code';
import { HttpExceptionFilter } from '../common/filters/http-exception.filter';
import { TransformInterceptor } from '../common/interceptors/transform.interceptor';
import { RepositoryTaskDraftApplyService } from './repository-task-draft-apply.service';
import { RepositoryTaskDraftsController } from './repository-task-drafts.controller';
import { RepositoryTaskDraftsService } from './repository-task-drafts.service';

/** HTTP 계층 계약: 경로·메서드·상태 코드, 인증, 공통 응답·오류 형식 */
describe('RepositoryTaskDraftsController (HTTP)', () => {
  let app: INestApplication;
  let baseUrl: string;
  const draftsService = { createDraft: jest.fn() };
  const applyService = { apply: jest.fn() };

  const draftFixture = {
    repositoryFullName: 'creative-semester26/backend',
    readme: { path: 'README.md', htmlUrl: null },
    tasks: [{ title: '인증 안정화', issueNumbers: [1], children: [] }],
    issues: [
      {
        number: 1,
        title: 'OAuth 콜백 state 검증',
        htmlUrl: 'https://github.com/creative-semester26/backend/issues/1',
        labels: [],
        mapped: true,
      },
    ],
    source: {
      readmeIncluded: true,
      readmeTruncated: false,
      issueCount: 1,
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
  };

  const post = (path: string, authorized = true) =>
    fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: authorized ? { authorization: 'Bearer test-token' } : {},
    });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [RepositoryTaskDraftsController],
      providers: [
        { provide: RepositoryTaskDraftsService, useValue: draftsService },
        { provide: RepositoryTaskDraftApplyService, useValue: applyService },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate(context: ExecutionContext) {
          const request = context.switchToHttp().getRequest<{
            headers: { authorization?: string };
            user?: { userId: string; githubId: string };
          }>();
          if (request.headers.authorization !== 'Bearer test-token') {
            throw new UnauthorizedException({
              errorCode: ErrorCode.TOKEN_MISSING,
              message: '로그인이 필요합니다.',
            });
          }
          request.user = { userId: 'user-1', githubId: 'github-user-1' };
          return true;
        },
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalInterceptors(new TransformInterceptor());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('POST /projects/:projectId/repository-task-drafts는 200과 공통 성공 형식으로 초안을 돌려준다', async () => {
    draftsService.createDraft.mockResolvedValue(draftFixture);

    const response = await post('/projects/project-1/repository-task-drafts');

    expect(response.status).toBe(200);
    expect(draftsService.createDraft).toHaveBeenCalledWith('project-1', 'user-1');
    await expect(response.json()).resolves.toEqual({
      success: true,
      data: draftFixture,
      message: '요청 성공',
    });
  });

  it('요청 본문이 있어도 무시하고 projectId·사용자만 넘긴다', async () => {
    draftsService.createDraft.mockResolvedValue(draftFixture);

    await fetch(`${baseUrl}/projects/project-1/repository-task-drafts`, {
      method: 'POST',
      headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
      body: JSON.stringify({ description: '무시된다' }),
    });

    expect(draftsService.createDraft).toHaveBeenCalledWith('project-1', 'user-1');
  });

  it('비로그인 요청은 401 TOKEN_MISSING이고 서비스를 호출하지 않는다', async () => {
    const response = await post('/projects/project-1/repository-task-drafts', false);

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      success: false,
      errorCode: ErrorCode.TOKEN_MISSING,
      message: '로그인이 필요합니다.',
    });
    expect(draftsService.createDraft).not.toHaveBeenCalled();
  });

  it('GET은 지원하지 않는다(404)', async () => {
    const response = await fetch(`${baseUrl}/projects/project-1/repository-task-drafts`, {
      headers: { authorization: 'Bearer test-token' },
    });

    expect(response.status).toBe(404);
    expect(draftsService.createDraft).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: '프로젝트 멤버 아님',
      error: () =>
        new ForbiddenException({
          errorCode: ErrorCode.PROJECT_ACCESS_DENIED,
          message: '이 프로젝트에 접근할 권한이 없습니다.',
        }),
      status: 403,
      errorCode: ErrorCode.PROJECT_ACCESS_DENIED,
    },
    {
      name: '저장소 미연결',
      error: () =>
        new NotFoundException({
          errorCode: ErrorCode.NOT_FOUND,
          message: '프로젝트에 연동된 GitHub 저장소가 없습니다.',
        }),
      status: 404,
      errorCode: ErrorCode.NOT_FOUND,
    },
    {
      name: 'README·Issue 없음',
      error: () =>
        new BadRequestException({
          errorCode: ErrorCode.VALIDATION_ERROR,
          message: '연결된 저장소에 README와 열린 Issue가 없어 Task Tree를 만들 수 없습니다.',
        }),
      status: 400,
      errorCode: ErrorCode.VALIDATION_ERROR,
    },
    {
      name: 'AI 호출 제한 초과',
      error: () =>
        new HttpException(
          { errorCode: ErrorCode.AI_RATE_LIMIT_EXCEEDED, message: 'AI 호출 횟수 제한을 초과했습니다.' },
          HttpStatus.TOO_MANY_REQUESTS,
        ),
      status: 429,
      errorCode: ErrorCode.AI_RATE_LIMIT_EXCEEDED,
    },
  ])('$name 오류는 $status $errorCode 공통 오류 형식으로 내려간다', async ({ error, status, errorCode }) => {
    const exception = error();
    draftsService.createDraft.mockRejectedValue(exception);

    const response = await post('/projects/project-1/repository-task-drafts');

    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({
      success: false,
      errorCode,
      message: (exception.getResponse() as { message: string }).message,
    });
  });

  it('AI 응답 실패처럼 HTTP 예외가 아닌 오류는 기존 규칙대로 500 INTERNAL_SERVER_ERROR다', async () => {
    draftsService.createDraft.mockRejectedValue(new Error('AI response could not be parsed as a Task Tree'));

    const response = await post('/projects/project-1/repository-task-drafts');

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      success: false,
      errorCode: ErrorCode.INTERNAL_SERVER_ERROR,
      message: '서버 오류가 발생했습니다',
    });
  });

  describe('POST /projects/:projectId/repository-task-drafts/apply', () => {
    const applyBody = {
      repositoryFullName: 'creative-semester26/backend',
      tasks: [{ title: '인증 기능', issueNumbers: [12], children: [] }],
    };
    const applied = {
      createdTaskCount: 1,
      createdLinkCount: 1,
      tasks: [{ id: 'task-1', title: '인증 기능', issueNumbers: [12], children: [] }],
    };

    const postApply = (authorized = true, payload: unknown = applyBody) =>
      fetch(`${baseUrl}/projects/project-1/repository-task-drafts/apply`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(authorized ? { authorization: 'Bearer test-token' } : {}),
        },
        body: JSON.stringify(payload),
      });

    it('201과 공통 성공 형식으로 저장 결과를 돌려주고 본문을 그대로 서비스에 넘긴다', async () => {
      applyService.apply.mockResolvedValue(applied);

      const response = await postApply();

      expect(response.status).toBe(201);
      expect(applyService.apply).toHaveBeenCalledWith('project-1', applyBody, 'user-1');
      expect(draftsService.createDraft).not.toHaveBeenCalled();
      await expect(response.json()).resolves.toEqual({
        success: true,
        data: applied,
        message: '요청 성공',
      });
    });

    it('비로그인 요청은 401 TOKEN_MISSING이고 서비스를 호출하지 않는다', async () => {
      const response = await postApply(false);

      expect(response.status).toBe(401);
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        errorCode: ErrorCode.TOKEN_MISSING,
      });
      expect(applyService.apply).not.toHaveBeenCalled();
    });

    it.each([
      [400, ErrorCode.VALIDATION_ERROR, 'tasks[0].title: Task 제목을 입력해 주세요.'],
      [400, ErrorCode.TASK_TREE_TOO_DEEP, 'Task Tree 깊이가 최대 5단계를 초과했습니다.'],
      [403, ErrorCode.PROJECT_ACCESS_DENIED, '이 프로젝트에 접근할 권한이 없습니다.'],
      [404, ErrorCode.NOT_FOUND, '프로젝트에 연동된 GitHub 저장소가 없습니다.'],
      [404, ErrorCode.GITHUB_ITEM_NOT_FOUND, '#12은(는) Issue가 아니라 PR입니다.'],
      [409, ErrorCode.TASK_TREE_NOT_EMPTY, '프로젝트에 이미 Task가 3개 있습니다.'],
      [409, ErrorCode.REPOSITORY_MISMATCH, '초안을 만든 저장소와 현재 연결된 저장소가 다릅니다.'],
      [409, ErrorCode.LINK_ALREADY_EXISTS, 'Issue #12은(는) 이미 Task에 매핑되어 있습니다.'],
    ])('%s %s 오류를 공통 오류 형식으로 내려 준다', async (status, errorCode, message) => {
      applyService.apply.mockRejectedValue(new HttpException({ errorCode, message }, status));

      const response = await postApply();

      expect(response.status).toBe(status);
      await expect(response.json()).resolves.toEqual({ success: false, errorCode, message });
    });

    it('본문이 100KB를 넘으면 기존 규칙대로 413 VALIDATION_ERROR이고 서비스를 호출하지 않는다', async () => {
      const response = await postApply(true, { ...applyBody, padding: 'x'.repeat(120 * 1024) });

      expect(response.status).toBe(413);
      await expect(response.json()).resolves.toMatchObject({ errorCode: ErrorCode.VALIDATION_ERROR });
      expect(applyService.apply).not.toHaveBeenCalled();
    });
  });
});
