import { ForbiddenException } from '@nestjs/common';
import { MemberRole, TaskStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { ProgressService } from './progress.service';

const NOW = new Date('2026-11-16T00:00:00.000Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000);

const tasks = [
  // 상위 Task는 대상이 아니다
  { id: 'root', parentId: null, title: '인증', status: TaskStatus.IN_PROGRESS, updatedAt: daysAgo(10), githubLinks: [] },
  // 연결 없음 → NO_LINK
  { id: 'a', parentId: 'root', title: '로그인', status: TaskStatus.IN_PROGRESS, updatedAt: daysAgo(1), githubLinks: [] },
  // 연결 5일 전, GitHub 활동도 5일 전 → NO_RECENT_UPDATE 5일
  {
    id: 'b',
    parentId: 'root',
    title: '재발급',
    status: TaskStatus.IN_PROGRESS,
    updatedAt: daysAgo(6),
    githubLinks: [{ createdAt: daysAgo(6), githubUpdatedAt: daysAgo(5) }],
  },
  // GitHub 활동이 어제 → 정체 아님
  {
    id: 'c',
    parentId: 'root',
    title: '로그아웃',
    status: TaskStatus.IN_PROGRESS,
    updatedAt: daysAgo(9),
    githubLinks: [{ createdAt: daysAgo(9), githubUpdatedAt: daysAgo(1) }],
  },
  // 진행 중이 아님 → 대상 아님
  { id: 'd', parentId: null, title: '문서', status: TaskStatus.NOT_STARTED, updatedAt: daysAgo(30), githubLinks: [] },
];

describe('ProgressService.getStalledTasks', () => {
  let prisma: { task: { findMany: jest.Mock } };
  let projectAccess: { requireMember: jest.Mock };
  let service: ProgressService;

  beforeEach(() => {
    prisma = { task: { findMany: jest.fn().mockResolvedValue(tasks) } };
    projectAccess = { requireMember: jest.fn().mockResolvedValue(MemberRole.MEMBER) };
    service = new ProgressService(
      prisma as unknown as PrismaService,
      projectAccess as unknown as ProjectAccessService,
    );
  });

  it('멤버 확인 후 Discord 요약과 같은 기준(오래 멈춘 순)으로 정체 Task를 돌려준다', async () => {
    const result = await service.getStalledTasks('project-1', 'user-1', NOW);

    expect(projectAccess.requireMember).toHaveBeenCalledWith('project-1', 'user-1');
    expect(prisma.task.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { projectId: 'project-1' },
        select: expect.objectContaining({
          githubLinks: { select: { createdAt: true, githubUpdatedAt: true } },
        }),
      }),
    );
    expect(result).toEqual({
      stalledAfterDays: 3,
      tasks: [
        { id: 'b', title: '재발급', reason: 'NO_RECENT_UPDATE', idleDays: 5 },
        { id: 'a', title: '로그인', reason: 'NO_LINK', idleDays: 1 },
      ],
    });
  });

  it('멤버가 아니면 Task를 읽지 않는다', async () => {
    projectAccess.requireMember.mockRejectedValue(new ForbiddenException());

    await expect(service.getStalledTasks('project-1', 'stranger', NOW)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.task.findMany).not.toHaveBeenCalled();
  });
});
