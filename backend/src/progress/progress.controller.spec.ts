import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { MemberRole, TaskStatus } from '@prisma/client';
import { AddressInfo } from 'net';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { TokenService } from '../auth/token.service';
import { HttpExceptionFilter } from '../common/filters/http-exception.filter';
import { TransformInterceptor } from '../common/interceptors/transform.interceptor';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { frontendMockProgress, loadFrontendTaskTree } from './fixtures/frontend-task-tree';
import { calculateProjectProgress } from './progress.calculator';
import { ProgressController } from './progress.controller';
import { ProgressService } from './progress.service';

const { NOT_STARTED, IN_PROGRESS, DONE } = TaskStatus;

/** 테스트 전용 서명 키. 실제 .env의 JWT_SECRET과 무관하다. */
const TEST_JWT_SECRET = 'progress-controller-spec-secret';

const users = [
  { id: 'owner', tokenVersion: 0 },
  { id: 'member', tokenVersion: 0 },
  { id: 'outsider', tokenVersion: 0 },
];

const projects = [
  { id: 'project-1', ownerId: 'owner', members: [{ userId: 'member', role: MemberRole.MEMBER }] },
  { id: 'project-2', ownerId: 'outsider', members: [] },
  { id: 'project-empty', ownerId: 'owner', members: [] },
];

/**
 * project-1: 기능 A(리프 3개 중 2개 완료) + 기능 B(리프 1개, 진행 중) + 단독 리프 C(완료)
 * → 리프 5개 중 완료 3개 = 60%
 */
const tasks = [
  { id: 'a', projectId: 'project-1', parentId: null, status: IN_PROGRESS },
  { id: 'a-1', projectId: 'project-1', parentId: 'a', status: DONE },
  { id: 'a-2', projectId: 'project-1', parentId: 'a', status: IN_PROGRESS },
  { id: 'a-2-i', projectId: 'project-1', parentId: 'a-2', status: DONE },
  { id: 'a-3', projectId: 'project-1', parentId: 'a', status: NOT_STARTED },
  { id: 'b', projectId: 'project-1', parentId: null, status: IN_PROGRESS },
  { id: 'b-1', projectId: 'project-1', parentId: 'b', status: IN_PROGRESS },
  { id: 'c', projectId: 'project-1', parentId: null, status: DONE },
  // 다른 프로젝트 Task. project-1 결과에 섞이면 안 된다.
  { id: 'x', projectId: 'project-2', parentId: null, status: DONE },
  { id: 'x-1', projectId: 'project-2', parentId: 'x', status: DONE },
];

/** 서비스·가드가 쓰는 Prisma 메서드만 흉내 낸 메모리 저장소 */
const fakePrisma = {
  user: {
    findUnique: jest.fn(({ where }) => Promise.resolve(users.find((u) => u.id === where.id) ?? null)),
  },
  project: {
    findUnique: jest.fn(({ where, select }) => {
      const project = projects.find((p) => p.id === where.id);
      if (!project) return Promise.resolve(null);
      const userId = select.members.where.userId;
      return Promise.resolve({
        ownerId: project.ownerId,
        members: project.members.filter((m) => m.userId === userId).map(({ role }) => ({ role })),
      });
    }),
  },
  task: {
    findMany: jest.fn(({ where }) =>
      Promise.resolve(
        tasks
          .filter((t) => t.projectId === where.projectId)
          .map(({ id, parentId, status }) => ({ id, parentId, status })),
      ),
    ),
  },
  githubLink: { findMany: jest.fn() },
};

describe('GET /projects/:projectId/progress (HTTP)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let jwt: JwtService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: TEST_JWT_SECRET, signOptions: { expiresIn: '5m' } })],
      controllers: [ProgressController],
      providers: [
        ProgressService,
        ProjectAccessService,
        TokenService,
        JwtAuthGuard,
        { provide: PrismaService, useValue: fakePrisma },
        { provide: ConfigService, useValue: { get: () => undefined } },
      ],
    }).compile();

    app = moduleRef.createNestApplication({ logger: false });
    // main.ts와 같은 전역 응답 래핑·예외 필터
    app.useGlobalInterceptors(new TransformInterceptor());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.listen(0, '127.0.0.1');
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    jwt = moduleRef.get(JwtService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    fakePrisma.task.findMany.mockClear();
    fakePrisma.githubLink.findMany.mockClear();
  });

  const call = async (projectId: string, userId?: string) => {
    const headers: Record<string, string> = {};
    if (userId) headers.Authorization = `Bearer ${jwt.sign({ sub: userId, githubId: `gh-${userId}`, ver: 0 })}`;
    const response = await fetch(`${baseUrl}/projects/${projectId}/progress`, { headers });
    return { status: response.status, body: await response.json() };
  };

  it('멤버는 200과 { success, data, message }로 진행률을 받는다', async () => {
    const { status, body } = await call('project-1', 'member');

    expect(status).toBe(200);
    expect(body).toEqual({
      success: true,
      message: '요청 성공',
      data: {
        projectProgress: 60,
        leafCounts: { total: 5, notStarted: 1, inProgress: 1, done: 3 },
        tasks: [
          { taskId: 'a', progressRate: 67 },
          { taskId: 'a-1', progressRate: 100 },
          { taskId: 'a-2', progressRate: 100 },
          { taskId: 'a-2-i', progressRate: 100 },
          { taskId: 'a-3', progressRate: 0 },
          { taskId: 'b', progressRate: 0 },
          { taskId: 'b-1', progressRate: 0 },
          { taskId: 'c', progressRate: 100 },
        ],
      },
    });
  });

  it('OWNER도 같은 값을 받는다', async () => {
    const owner = await call('project-1', 'owner');
    const member = await call('project-1', 'member');
    expect(owner.status).toBe(200);
    expect(owner.body.data).toEqual(member.body.data);
  });

  it('응답은 Task 데이터 외의 정보(토큰·사용자 id·GitHub 상태)를 담지 않는다', async () => {
    const { body } = await call('project-1', 'member');
    expect(Object.keys(body.data).sort()).toEqual(['leafCounts', 'projectProgress', 'tasks']);
    for (const task of body.data.tasks) expect(Object.keys(task).sort()).toEqual(['progressRate', 'taskId']);
    expect(JSON.stringify(body)).not.toMatch(/Bearer|eyJ|accessToken|owner|member/);
    expect(fakePrisma.githubLink.findMany).not.toHaveBeenCalled();
  });

  it('진행률과 리프 개수가 서로 맞는다', async () => {
    const { body } = await call('project-1', 'member');
    const { projectProgress, leafCounts } = body.data;
    expect(leafCounts.notStarted + leafCounts.inProgress + leafCounts.done).toBe(leafCounts.total);
    expect(projectProgress).toBe(Math.round((leafCounts.done / leafCounts.total) * 100));
  });

  it('ProgressService 계산 결과를 그대로 쓴다', async () => {
    const { body } = await call('project-1', 'member');
    const expected = calculateProjectProgress(
      tasks.filter((t) => t.projectId === 'project-1').map(({ id, parentId, status }) => ({ id, parentId, status })),
    );
    expect(body.data.projectProgress).toBe(expected.projectProgress);
    expect(body.data.leafCounts).toEqual(expected.leafCounts);
    expect(body.data.tasks).toEqual(expected.tasks.map(({ taskId, progressRate }) => ({ taskId, progressRate })));
  });

  it('프론트 목 API 응답(projectProgress·tasks)과 같은 값이다', async () => {
    const { body } = await call('project-1', 'member');
    const frontendTasks = tasks
      .filter((t) => t.projectId === 'project-1')
      .map((t) => ({ ...t, title: t.id, progressRate: 0, assignee: null }));
    const { leafCounts, ...contract } = body.data;
    expect(leafCounts).toBeDefined();
    expect(contract).toEqual(frontendMockProgress(loadFrontendTaskTree(), frontendTasks));
  });

  it('Task가 없는 프로젝트는 200과 0%', async () => {
    const { status, body } = await call('project-empty', 'owner');
    expect(status).toBe(200);
    expect(body.data).toEqual({
      projectProgress: 0,
      leafCounts: { total: 0, notStarted: 0, inProgress: 0, done: 0 },
      tasks: [],
    });
  });

  it('프로젝트마다 자기 Task만 계산한다', async () => {
    const { body } = await call('project-2', 'outsider');
    expect(body.data.tasks.map((t: { taskId: string }) => t.taskId)).toEqual(['x', 'x-1']);
    expect(body.data.projectProgress).toBe(100);
    expect(fakePrisma.task.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { projectId: 'project-2' } }),
    );
  });

  it('멤버가 아니면 403 PROJECT_ACCESS_DENIED이고 Task를 읽지 않는다', async () => {
    const { status, body } = await call('project-2', 'member');
    expect(status).toBe(403);
    expect(body).toMatchObject({ success: false, errorCode: 'PROJECT_ACCESS_DENIED' });
    expect(body).not.toHaveProperty('data');
    expect(fakePrisma.task.findMany).not.toHaveBeenCalled();
  });

  it('없는 프로젝트는 404 PROJECT_NOT_FOUND', async () => {
    const { status, body } = await call('no-such-project', 'member');
    expect(status).toBe(404);
    expect(body).toMatchObject({ success: false, errorCode: 'PROJECT_NOT_FOUND' });
  });

  it('토큰이 없으면 401 TOKEN_MISSING', async () => {
    const { status, body } = await call('project-1');
    expect(status).toBe(401);
    expect(body).toMatchObject({ success: false, errorCode: 'TOKEN_MISSING' });
    expect(fakePrisma.task.findMany).not.toHaveBeenCalled();
  });

  it('잘못된 토큰이면 401 TOKEN_INVALID', async () => {
    const response = await fetch(`${baseUrl}/projects/project-1/progress`, {
      headers: { Authorization: 'Bearer not-a-jwt' },
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ success: false, errorCode: 'TOKEN_INVALID' });
  });
});
