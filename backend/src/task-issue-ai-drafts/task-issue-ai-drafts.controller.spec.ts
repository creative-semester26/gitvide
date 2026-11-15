import {
  ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  INestApplication,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TaskIssueAiEmptyResponseError } from '../ai/task-issue-ai-draft';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ErrorCode } from '../common/constants/error-code';
import { HttpExceptionFilter } from '../common/filters/http-exception.filter';
import { TransformInterceptor } from '../common/interceptors/transform.interceptor';
import { TaskIssuesController } from '../task-issues/task-issues.controller';
import { TaskIssuesService } from '../task-issues/task-issues.service';
import { TaskIssueAiDraftsController } from './task-issue-ai-drafts.controller';
import { TaskIssueAiDraftsService } from './task-issue-ai-drafts.service';

/**
 * HTTP 계층 계약: 경로·메서드·상태 코드, 인증, 공통 응답·오류 형식.
 * 팀원 A의 TaskIssuesController와 같은 앱에 올려, 같은 경로 접두어에서 서로의 경로를 가로채지 않는지 함께 확인한다.
 */
describe('TaskIssueAiDraftsController (HTTP)', () => {
  let app: INestApplication;
  let baseUrl: string;
  const aiDrafts = { generate: jest.fn() };
  const taskIssues = { preview: jest.fn(), create: jest.fn() };

  const aiDraft = {
    title: 'JWT 재발급 API',
    body: '## 개요\n\n재발급\n\n---\nTask: task-1',
    source: { readmeIncluded: false, readmeTruncated: false },
  };

  const request = (method: string, path: string, authorized = true, body?: unknown) =>
    fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(authorized ? { authorization: 'Bearer test-token' } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [TaskIssuesController, TaskIssueAiDraftsController],
      providers: [
        { provide: TaskIssuesService, useValue: taskIssues },
        { provide: TaskIssueAiDraftsService, useValue: aiDrafts },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate(context: ExecutionContext) {
          const req = context.switchToHttp().getRequest<{
            headers: { authorization?: string };
            user?: { userId: string; githubId: string };
          }>();
          if (req.headers.authorization !== 'Bearer test-token') {
            throw new UnauthorizedException({
              errorCode: ErrorCode.TOKEN_MISSING,
              message: '로그인이 필요합니다.',
            });
          }
          req.user = { userId: 'user-1', githubId: 'github-user-1' };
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

  it('POST /tasks/:taskId/github-issues/ai-draft는 200과 공통 성공 형식으로 초안을 돌려준다', async () => {
    aiDrafts.generate.mockResolvedValue(aiDraft);

    const response = await request('POST', '/tasks/task-1/github-issues/ai-draft');

    expect(response.status).toBe(200);
    expect(aiDrafts.generate).toHaveBeenCalledWith('task-1', 'user-1');
    await expect(response.json()).resolves.toEqual({
      success: true,
      data: aiDraft,
      message: '요청 성공',
    });
    expect(taskIssues.create).not.toHaveBeenCalled();
    expect(taskIssues.preview).not.toHaveBeenCalled();
  });

  it('요청 본문이 있어도 무시하고 taskId·사용자만 넘긴다', async () => {
    aiDrafts.generate.mockResolvedValue(aiDraft);

    await request('POST', '/tasks/task-1/github-issues/ai-draft', true, { title: '무시된다' });

    expect(aiDrafts.generate).toHaveBeenCalledWith('task-1', 'user-1');
  });

  it('GET은 지원하지 않는다(404)', async () => {
    const response = await request('GET', '/tasks/task-1/github-issues/ai-draft');

    expect(response.status).toBe(404);
    expect(aiDrafts.generate).not.toHaveBeenCalled();
  });

  it('비로그인 요청은 401 TOKEN_MISSING이고 서비스를 호출하지 않는다', async () => {
    const response = await request('POST', '/tasks/task-1/github-issues/ai-draft', false);

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      errorCode: ErrorCode.TOKEN_MISSING,
    });
    expect(aiDrafts.generate).not.toHaveBeenCalled();
  });

  it.each([
    [404, ErrorCode.TASK_NOT_FOUND, () => new NotFoundException({ errorCode: ErrorCode.TASK_NOT_FOUND, message: 'Task를 찾을 수 없습니다.' })],
    [403, ErrorCode.PROJECT_ACCESS_DENIED, () => new ForbiddenException({ errorCode: ErrorCode.PROJECT_ACCESS_DENIED, message: '이 프로젝트에 접근할 권한이 없습니다.' })],
    [404, ErrorCode.NOT_FOUND, () => new NotFoundException({ errorCode: ErrorCode.NOT_FOUND, message: '프로젝트에 연동된 GitHub 저장소가 없습니다.' })],
    [
      429,
      ErrorCode.AI_RATE_LIMIT_EXCEEDED,
      () =>
        new HttpException(
          { errorCode: ErrorCode.AI_RATE_LIMIT_EXCEEDED, message: 'AI 호출 횟수 제한을 초과했습니다.' },
          HttpStatus.TOO_MANY_REQUESTS,
        ),
    ],
  ])('%s %s 오류를 공통 오류 형식으로 내려 준다', async (status, errorCode, error) => {
    const exception = error();
    aiDrafts.generate.mockRejectedValue(exception);

    const response = await request('POST', '/tasks/task-1/github-issues/ai-draft');

    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({
      success: false,
      errorCode,
      message: (exception.getResponse() as { message: string }).message,
    });
  });

  it.each([
    ['AI 응답 파싱 실패', new Error('AI response could not be parsed as a Task Tree')],
    ['쓸 내용이 없는 AI 응답', new TaskIssueAiEmptyResponseError()],
  ])('%s는 기존 AI 기능과 같이 500 INTERNAL_SERVER_ERROR다', async (_label, error) => {
    aiDrafts.generate.mockRejectedValue(error);

    const response = await request('POST', '/tasks/task-1/github-issues/ai-draft');

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      success: false,
      errorCode: ErrorCode.INTERNAL_SERVER_ERROR,
      message: '서버 오류가 발생했습니다',
    });
  });

  describe('팀원 A의 경로는 그대로 A 컨트롤러로 간다', () => {
    it('GET /tasks/:taskId/github-issues/draft는 A의 기본 초안 미리보기(200)다', async () => {
      const preview = { title: 'JWT 재발급', body: '## 할 일\n\n- JWT 재발급\n\n---\nTask: task-1' };
      taskIssues.preview.mockResolvedValue(preview);

      const response = await request('GET', '/tasks/task-1/github-issues/draft');

      expect(response.status).toBe(200);
      expect(taskIssues.preview).toHaveBeenCalledWith('task-1', 'user-1');
      await expect(response.json()).resolves.toEqual({ success: true, data: preview, message: '요청 성공' });
      expect(aiDrafts.generate).not.toHaveBeenCalled();
    });

    it('POST /tasks/:taskId/github-issues는 A의 생성 API(201)이고 본문을 그대로 넘긴다', async () => {
      const created = { issue: { number: 77 }, link: { id: 'link-1' } };
      taskIssues.create.mockResolvedValue(created);

      const response = await request('POST', '/tasks/task-1/github-issues', true, {
        title: aiDraft.title,
        body: aiDraft.body,
      });

      expect(response.status).toBe(201);
      expect(taskIssues.create).toHaveBeenCalledWith(
        'task-1',
        { title: aiDraft.title, body: aiDraft.body },
        'user-1',
      );
      await expect(response.json()).resolves.toEqual({ success: true, data: created, message: '요청 성공' });
      expect(aiDrafts.generate).not.toHaveBeenCalled();
    });
  });
});
