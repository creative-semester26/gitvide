import { ExecutionContext, INestApplication, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ErrorCode } from '../common/constants/error-code';
import { HttpExceptionFilter } from '../common/filters/http-exception.filter';
import { TransformInterceptor } from '../common/interceptors/transform.interceptor';
import { GithubService } from '../github/github.service';
import { UserGithubController } from '../github/user-github.controller';
import { ProjectDescriptionDraftsController } from './project-description-drafts.controller';
import { ProjectDescriptionDraftsService } from './project-description-drafts.service';

/** HTTP 계층 계약: 경로·메서드·상태 코드, 인증, 요청 본문 검증, 공통 응답 형식 */
describe('ProjectDescriptionDraftsController · UserGithubController (HTTP)', () => {
  let app: INestApplication;
  let baseUrl: string;
  const drafts = { generate: jest.fn() };
  const github = { listUserRepositories: jest.fn() };

  const draft = {
    repositoryFullName: 'team/repo',
    name: 'GitVide',
    description: 'AI로 Task를 분해한다.',
    readme: { path: 'README.md', htmlUrl: null, truncated: false },
    documents: [],
    skippedDocuments: [],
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
      controllers: [ProjectDescriptionDraftsController, UserGithubController],
      providers: [
        { provide: ProjectDescriptionDraftsService, useValue: drafts },
        { provide: GithubService, useValue: github },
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
            throw new UnauthorizedException({ errorCode: ErrorCode.TOKEN_MISSING, message: '로그인이 필요합니다.' });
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

  describe('POST /projects/:projectId/description-drafts', () => {
    it('본문 없이 부르면 문서 없이 초안을 만들고 200 공통 성공 형식으로 돌려준다', async () => {
      drafts.generate.mockResolvedValue(draft);

      const response = await request('POST', '/projects/project-1/description-drafts');

      expect(response.status).toBe(200);
      expect(drafts.generate).toHaveBeenCalledWith('project-1', 'user-1', []);
      await expect(response.json()).resolves.toMatchObject({ success: true, data: draft });
    });

    it('documentPaths는 중복을 합쳐 서비스에 넘긴다', async () => {
      drafts.generate.mockResolvedValue(draft);

      await request('POST', '/projects/project-1/description-drafts', true, {
        documentPaths: ['docs/plan.md', 'docs/plan.md', 'notes.txt'],
      });

      expect(drafts.generate).toHaveBeenCalledWith('project-1', 'user-1', ['docs/plan.md', 'notes.txt']);
    });

    it.each([
      ['문자열 배열이 아님', { documentPaths: 'docs/plan.md' }],
      ['4개 이상', { documentPaths: ['a.md', 'b.md', 'c.md', 'd.md'] }],
      ['.md/.txt가 아님', { documentPaths: ['src/main.ts'] }],
      ['상위 경로', { documentPaths: ['../secret.md'] }],
    ])('잘못된 documentPaths(%s)는 서비스 호출 전에 400 VALIDATION_ERROR', async (_label, body) => {
      const response = await request('POST', '/projects/project-1/description-drafts', true, body);

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        errorCode: ErrorCode.VALIDATION_ERROR,
      });
      expect(drafts.generate).not.toHaveBeenCalled();
    });

    it('비로그인 요청은 401이고 서비스를 호출하지 않는다', async () => {
      const response = await request('POST', '/projects/project-1/description-drafts', false);

      expect(response.status).toBe(401);
      expect(drafts.generate).not.toHaveBeenCalled();
    });
  });

  describe('GET /github/repos', () => {
    it('로그인 사용자의 레포 목록을 돌려준다', async () => {
      const repos = [{ fullName: 'team/repo' }];
      github.listUserRepositories.mockResolvedValue(repos);

      const response = await request('GET', '/github/repos');

      expect(response.status).toBe(200);
      expect(github.listUserRepositories).toHaveBeenCalledWith('user-1');
      await expect(response.json()).resolves.toMatchObject({ success: true, data: repos });
    });

    it('비로그인 요청은 401이다', async () => {
      const response = await request('GET', '/github/repos', false);

      expect(response.status).toBe(401);
      expect(github.listUserRepositories).not.toHaveBeenCalled();
    });
  });
});
