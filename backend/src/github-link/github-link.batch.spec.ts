import { HttpException } from '@nestjs/common';
import { GithubLinkState, GithubLinkType } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { GithubService } from '../github/github.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { GithubLinkService } from './github-link.service';

/** 저장소 초안 저장에서 쓰는 묶음 매핑 메서드(ensureNoneLinked, createLinksInTransaction) */
describe('GithubLinkService 묶음 매핑 (트랜잭션용)', () => {
  let prisma: {
    githubLink: {
      findFirst: jest.Mock;
      findMany: jest.Mock;
      createMany: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
      delete: jest.Mock;
      deleteMany: jest.Mock;
    };
    $transaction: jest.Mock;
  };
  let service: GithubLinkService;

  const conflictOf = async (promise: Promise<unknown>) => {
    const error = await promise.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpException);
    const exception = error as HttpException;
    return {
      status: exception.getStatus(),
      ...(exception.getResponse() as { errorCode: string; message: string }),
    };
  };

  beforeEach(() => {
    prisma = {
      githubLink: {
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        createMany: jest.fn(({ data }) => Promise.resolve({ count: data.length })),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        delete: jest.fn(),
        deleteMany: jest.fn(),
      },
      $transaction: jest.fn(),
    };
    service = new GithubLinkService(
      prisma as unknown as PrismaService,
      {} as ProjectAccessService,
      {} as GithubService,
    );
  });

  describe('ensureNoneLinked', () => {
    it('같은 프로젝트·유형의 번호들을 한 번의 조회로 확인한다', async () => {
      await service.ensureNoneLinked(prisma as never, 'project-1', GithubLinkType.ISSUE, [12, 15]);

      expect(prisma.githubLink.findMany).toHaveBeenCalledTimes(1);
      expect(prisma.githubLink.findMany).toHaveBeenCalledWith({
        where: { projectId: 'project-1', type: GithubLinkType.ISSUE, issuePrNumber: { in: [12, 15] } },
        select: { issuePrNumber: true, taskId: true },
        orderBy: { issuePrNumber: 'asc' },
      });
    });

    it('번호가 없으면 조회하지 않는다', async () => {
      await service.ensureNoneLinked(prisma as never, 'project-1', GithubLinkType.ISSUE, []);

      expect(prisma.githubLink.findMany).not.toHaveBeenCalled();
    });

    it('Task에 매핑된 Issue가 있으면 단건 등록과 같은 문구의 409 LINK_ALREADY_EXISTS다', async () => {
      prisma.githubLink.findMany.mockResolvedValue([{ issuePrNumber: 12, taskId: 'task-9' }]);

      await expect(
        conflictOf(service.ensureNoneLinked(prisma as never, 'project-1', GithubLinkType.ISSUE, [12])),
      ).resolves.toEqual({
        status: 409,
        errorCode: ErrorCode.LINK_ALREADY_EXISTS,
        message: 'Issue #12은(는) 이미 Task에 매핑되어 있습니다. 기존 매핑을 해제한 뒤 다시 시도해 주세요.',
      });
    });

    it('Task가 삭제되어 남은 프로젝트 단위 매핑도 중복으로 보고, 여러 건이면 건수를 덧붙인다', async () => {
      prisma.githubLink.findMany.mockResolvedValue([
        { issuePrNumber: 3, taskId: null },
        { issuePrNumber: 7, taskId: 'task-1' },
      ]);

      await expect(
        conflictOf(service.ensureNoneLinked(prisma as never, 'project-1', GithubLinkType.ISSUE, [3, 7])),
      ).resolves.toEqual({
        status: 409,
        errorCode: ErrorCode.LINK_ALREADY_EXISTS,
        message:
          'Issue #3 (외 1건)은(는) 이미 프로젝트 단위 매핑으로 남아 있습니다. 기존 매핑을 해제한 뒤 다시 시도해 주세요.',
      });
    });
  });

  describe('createLinksInTransaction', () => {
    it('넘긴 트랜잭션 클라이언트로 GitHub에서 확인한 상태와 등록 시각을 함께 저장한다', async () => {
      const tx = { githubLink: { createMany: jest.fn().mockResolvedValue({ count: 2 }) } };
      const syncedAt = new Date('2026-11-08T00:00:00Z');

      const count = await service.createLinksInTransaction(
        tx as never,
        'project-1',
        [
          { taskId: 'task-1', issuePrNumber: 12, type: GithubLinkType.ISSUE, state: GithubLinkState.OPEN },
          { taskId: 'task-2', issuePrNumber: 15, type: GithubLinkType.ISSUE, state: GithubLinkState.CLOSED },
        ],
        syncedAt,
      );

      expect(count).toBe(2);
      expect(tx.githubLink.createMany).toHaveBeenCalledWith({
        data: [
          { projectId: 'project-1', taskId: 'task-1', issuePrNumber: 12, type: 'ISSUE', state: 'OPEN', lastSyncedAt: syncedAt },
          { projectId: 'project-1', taskId: 'task-2', issuePrNumber: 15, type: 'ISSUE', state: 'CLOSED', lastSyncedAt: syncedAt },
        ],
      });
      // 직접 트랜잭션을 열지 않고 기존 매핑도 건드리지 않는다
      expect(prisma.$transaction).not.toHaveBeenCalled();
      for (const method of ['update', 'updateMany', 'delete', 'deleteMany'] as const) {
        expect(prisma.githubLink[method]).not.toHaveBeenCalled();
      }
    });

    it('저장할 매핑이 없으면 아무것도 하지 않고 0을 돌려준다', async () => {
      const tx = { githubLink: { createMany: jest.fn() } };

      await expect(
        service.createLinksInTransaction(tx as never, 'project-1', [], new Date()),
      ).resolves.toBe(0);
      expect(tx.githubLink.createMany).not.toHaveBeenCalled();
    });
  });
});
