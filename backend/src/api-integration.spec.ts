import {
  ExecutionContext,
  ForbiddenException,
  INestApplication,
  UnauthorizedException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppController } from './app.controller';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { ErrorCode } from './common/constants/error-code';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { ProjectsController } from './projects/projects.controller';
import { ProjectsService } from './projects/projects.service';
import { TasksController } from './tasks/tasks.controller';
import { TasksService } from './tasks/tasks.service';

describe('Backend API integration contract', () => {
  let app: INestApplication;
  let baseUrl: string;

  const projectsService = {
    findMine: jest.fn(),
  };
  const tasksService = {
    findTree: jest.fn(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AppController, ProjectsController, TasksController],
      providers: [
        { provide: ProjectsService, useValue: projectsService },
        { provide: TasksService, useValue: tasksService },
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

  it('health 응답도 공통 성공 응답 형식으로 감싼다', async () => {
    const response = await fetch(`${baseUrl}/health`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      success: true,
      data: { status: 'ok' },
      message: '요청 성공',
    });
  });

  it('인증된 프로젝트 목록 요청에 사용자 ID를 전달하고 공통 성공 형식을 반환한다', async () => {
    const projects = [{ id: 'project-1', myRole: 'OWNER', memberCount: 1 }];
    projectsService.findMine.mockResolvedValue(projects);

    const response = await fetch(`${baseUrl}/projects`, {
      headers: { authorization: 'Bearer test-token' },
    });

    expect(response.status).toBe(200);
    expect(projectsService.findMine).toHaveBeenCalledWith('user-1');
    await expect(response.json()).resolves.toEqual({
      success: true,
      data: projects,
      message: '요청 성공',
    });
  });

  it('인증된 Task Tree 요청에 projectId와 사용자 ID를 전달하고 빈 배열을 유지한다', async () => {
    tasksService.findTree.mockResolvedValue([]);

    const response = await fetch(`${baseUrl}/projects/project-1/tasks`, {
      headers: { authorization: 'Bearer test-token' },
    });

    expect(response.status).toBe(200);
    expect(tasksService.findTree).toHaveBeenCalledWith('project-1', 'user-1');
    await expect(response.json()).resolves.toEqual({
      success: true,
      data: [],
      message: '요청 성공',
    });
  });

  it('미인증 프로젝트 요청을 표준 오류 응답으로 반환한다', async () => {
    const response = await fetch(`${baseUrl}/projects`);

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      success: false,
      errorCode: ErrorCode.TOKEN_MISSING,
      message: '로그인이 필요합니다.',
    });
    expect(projectsService.findMine).not.toHaveBeenCalled();
  });

  it('서비스 권한 오류를 HTTP 상태와 표준 오류 응답으로 보존한다', async () => {
    projectsService.findMine.mockRejectedValue(
      new ForbiddenException({
        errorCode: ErrorCode.PROJECT_ACCESS_DENIED,
        message: '프로젝트 멤버가 아닙니다.',
      }),
    );

    const response = await fetch(`${baseUrl}/projects`, {
      headers: { authorization: 'Bearer test-token' },
    });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      success: false,
      errorCode: ErrorCode.PROJECT_ACCESS_DENIED,
      message: '프로젝트 멤버가 아닙니다.',
    });
  });
});
