import { ForbiddenException } from '@nestjs/common';
import { MemberRole, TaskStatus } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { ProgressSnapshotsService } from './progress-snapshots.service';
import { addDays, formatDate, seoulHour, toSeoulDate } from './snapshot-date';

describe('snapshot-date - 서울 기준 날짜', () => {
  it('UTC 15시 이후는 서울 기준 다음 날이다', () => {
    expect(formatDate(toSeoulDate(new Date('2026-11-08T14:59:59Z')))).toBe('2026-11-08');
    expect(formatDate(toSeoulDate(new Date('2026-11-08T15:00:00Z')))).toBe('2026-11-09');
  });

  it('서울 기준 시각과 날짜 더하기', () => {
    expect(seoulHour(new Date('2026-11-08T00:30:00Z'))).toBe(9);
    expect(formatDate(addDays(new Date('2026-12-31T00:00:00Z'), 1))).toBe('2027-01-01');
  });
});

describe('ProgressSnapshotsService', () => {
  const tasks = [
    { id: 'p', parentId: null, status: TaskStatus.IN_PROGRESS },
    { id: 'a', parentId: 'p', status: TaskStatus.DONE },
    { id: 'b', parentId: 'p', status: TaskStatus.IN_PROGRESS },
    { id: 'c', parentId: null, status: TaskStatus.NOT_STARTED },
  ];
  let prisma: {
    task: { findMany: jest.Mock };
    progressSnapshot: { upsert: jest.Mock; findMany: jest.Mock; findFirst: jest.Mock };
  };
  let access: { requireMember: jest.Mock };
  let service: ProgressSnapshotsService;

  beforeEach(() => {
    prisma = {
      task: { findMany: jest.fn().mockResolvedValue(tasks) },
      progressSnapshot: {
        upsert: jest.fn(({ create }) => Promise.resolve(create)),
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };
    access = { requireMember: jest.fn().mockResolvedValue(MemberRole.MEMBER) };
    service = new ProgressSnapshotsService(
      prisma as unknown as PrismaService,
      access as unknown as ProjectAccessService,
    );
  });

  it('진행률 API와 같은 규칙(리프 기준)으로 오늘 스냅샷을 upsert한다', async () => {
    await service.recordToday('project-1', new Date('2026-11-08T16:00:00Z'));

    const date = new Date('2026-11-09T00:00:00Z');
    const values = {
      progress: 33,
      totalLeafCount: 3,
      doneLeafCount: 1,
      inProgressCount: 1,
      notStartedCount: 1,
    };
    expect(prisma.progressSnapshot.upsert).toHaveBeenCalledWith({
      where: { projectId_date: { projectId: 'project-1', date } },
      create: { projectId: 'project-1', date, ...values },
      update: values,
    });
  });

  it('호출하는 쪽의 트랜잭션 클라이언트로 기록할 수 있다', async () => {
    const tx = {
      task: { findMany: jest.fn().mockResolvedValue([]) },
      progressSnapshot: { upsert: jest.fn().mockResolvedValue({}) },
    };
    await service.recordToday('project-1', new Date(), tx as never);

    expect(tx.progressSnapshot.upsert).toHaveBeenCalled();
    expect(prisma.progressSnapshot.upsert).not.toHaveBeenCalled();
  });

  it('최근 N일(오늘 포함) 기록을 날짜 오름차순으로 YYYY-MM-DD와 함께 돌려준다', async () => {
    prisma.progressSnapshot.findMany.mockResolvedValue([
      {
        date: new Date('2026-11-07T00:00:00Z'),
        progress: 40,
        totalLeafCount: 5,
        doneLeafCount: 2,
        inProgressCount: 1,
        notStartedCount: 2,
      },
    ]);

    const result = await service.listRecent('project-1', 'user-1', '7', new Date('2026-11-08T03:00:00Z'));

    expect(access.requireMember).toHaveBeenCalledWith('project-1', 'user-1');
    expect(prisma.progressSnapshot.findMany).toHaveBeenCalledWith({
      where: { projectId: 'project-1', date: { gte: new Date('2026-11-02T00:00:00Z') } },
      orderBy: { date: 'asc' },
    });
    expect(result).toEqual([
      {
        date: '2026-11-07',
        progress: 40,
        totalLeafCount: 5,
        doneLeafCount: 2,
        inProgressCount: 1,
        notStartedCount: 2,
      },
    ]);
  });

  it('days를 생략하면 30일', async () => {
    await service.listRecent('project-1', 'user-1', undefined, new Date('2026-11-30T03:00:00Z'));
    expect(prisma.progressSnapshot.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { projectId: 'project-1', date: { gte: new Date('2026-11-01T00:00:00Z') } } }),
    );
  });

  it.each(['0', '181', '1.5', 'abc'])('days=%s는 VALIDATION_ERROR (권한 확인 전에 거른다)', async (days) => {
    await expect(service.listRecent('project-1', 'user-1', days)).rejects.toMatchObject({
      response: { errorCode: ErrorCode.VALIDATION_ERROR },
    });
    expect(access.requireMember).not.toHaveBeenCalled();
  });

  it('비멤버는 조회할 수 없다', async () => {
    access.requireMember.mockRejectedValue(
      new ForbiddenException({ errorCode: ErrorCode.PROJECT_ACCESS_DENIED }),
    );
    await expect(service.listRecent('project-1', 'outsider')).rejects.toMatchObject({
      response: { errorCode: ErrorCode.PROJECT_ACCESS_DENIED },
    });
    expect(prisma.progressSnapshot.findMany).not.toHaveBeenCalled();
  });
});
