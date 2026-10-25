import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { MemberRole, TaskStatus } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { ProgressService } from './progress.service';

const { NOT_STARTED, IN_PROGRESS, DONE } = TaskStatus;

/** 두 프로젝트의 Task가 한 테이블에 섞여 있는 상태 */
const rows = [
  { id: 'p1-root', projectId: 'project-1', parentId: null, status: IN_PROGRESS },
  { id: 'p1-a', projectId: 'project-1', parentId: 'p1-root', status: DONE },
  { id: 'p1-b', projectId: 'project-1', parentId: 'p1-root', status: NOT_STARTED },
  { id: 'p1-c', projectId: 'project-1', parentId: null, status: DONE },
  { id: 'p2-root', projectId: 'project-2', parentId: null, status: DONE },
  { id: 'p2-a', projectId: 'project-2', parentId: 'p2-root', status: DONE },
  // 다른 프로젝트 Task 밑에 잘못 붙은 row. project-1의 리프 수를 바꾸면 안 된다.
  { id: 'p2-stray', projectId: 'project-2', parentId: 'p1-c', status: NOT_STARTED },
];

describe('ProgressService', () => {
  let prisma: { task: { findMany: jest.Mock }; githubLink: { findMany: jest.Mock } };
  let projectAccess: { requireMember: jest.Mock };
  let service: ProgressService;

  beforeEach(() => {
    prisma = {
      task: {
        findMany: jest.fn(({ where }) =>
          Promise.resolve(
            rows
              .filter((row) => row.projectId === where.projectId)
              .map(({ id, parentId, status }) => ({ id, parentId, status })),
          ),
        ),
      },
      githubLink: { findMany: jest.fn() },
    };
    projectAccess = { requireMember: jest.fn().mockResolvedValue(MemberRole.MEMBER) };
    service = new ProgressService(
      prisma as unknown as PrismaService,
      projectAccess as unknown as ProjectAccessService,
    );
  });

  it('프로젝트 멤버 확인 후 그 프로젝트 Task만 읽어 계산한다', async () => {
    const result = await service.getProjectProgress('project-1', 'user-1');

    expect(projectAccess.requireMember).toHaveBeenCalledWith('project-1', 'user-1');
    expect(prisma.task.findMany).toHaveBeenCalledWith({
      where: { projectId: 'project-1' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, parentId: true, status: true },
    });
    // 리프: p1-a(DONE) · p1-b · p1-c(DONE). project-2의 p2-stray가 p1-c를 부모로 삼아도 p1-c는 리프다.
    expect(result.leafCounts).toEqual({ total: 3, notStarted: 1, inProgress: 0, done: 2 });
    expect(result.projectProgress).toBe(67);
    expect(result.tasks.map((t) => t.taskId)).toEqual(['p1-root', 'p1-a', 'p1-b', 'p1-c']);
  });

  it('다른 프로젝트 결과에 섞이지 않는다', async () => {
    const result = await service.getProjectProgress('project-2', 'user-1');

    // p2-stray는 부모(p1-c)가 이 프로젝트에 없으므로 최상위 리프로 센다.
    expect(result.tasks.map((t) => [t.taskId, t.isLeaf])).toEqual([
      ['p2-root', false],
      ['p2-a', true],
      ['p2-stray', true],
    ]);
    expect(result.projectProgress).toBe(50);
  });

  it('Task가 없는 프로젝트는 0%', async () => {
    const result = await service.getProjectProgress('project-empty', 'user-1');
    expect(result).toEqual({
      projectProgress: 0,
      leafCounts: { total: 0, notStarted: 0, inProgress: 0, done: 0 },
      tasks: [],
    });
  });

  it('GitHub 매핑은 조회하지 않는다 (완료 판정은 Task 상태 기준)', async () => {
    await service.getProjectProgress('project-1', 'user-1');
    expect(prisma.githubLink.findMany).not.toHaveBeenCalled();
  });

  it.each([
    ['없는 프로젝트', new NotFoundException({ errorCode: ErrorCode.PROJECT_NOT_FOUND, message: 'x' })],
    ['멤버가 아님', new ForbiddenException({ errorCode: ErrorCode.PROJECT_ACCESS_DENIED, message: 'x' })],
  ])('%s이면 권한 오류를 그대로 던지고 Task를 읽지 않는다', async (_label, error) => {
    projectAccess.requireMember.mockRejectedValue(error);

    await expect(service.getProjectProgress('project-1', 'user-1')).rejects.toBe(error);
    expect(prisma.task.findMany).not.toHaveBeenCalled();
  });
});
