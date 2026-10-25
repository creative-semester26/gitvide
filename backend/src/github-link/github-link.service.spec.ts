import { GithubLink, GithubLinkState, GithubLinkType, Project, Task } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { GithubService } from '../github/github.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { CreateGithubLinkInput, GithubLinkService } from './github-link.service';

const projectFixture = (overrides: Partial<Project> = {}): Project =>
  ({
    id: 'project-1',
    ownerId: 'user-1',
    name: '테스트 프로젝트',
    description: null,
    visibility: 'PRIVATE',
    repositoryFullName: 'creative-semester26/backend',
    createdAt: new Date('2026-09-27T00:00:00Z'),
    updatedAt: new Date('2026-09-27T00:00:00Z'),
    ...overrides,
  }) as Project;

const taskFixture = (overrides: Partial<Task> = {}): Task =>
  ({
    id: 'task-1',
    projectId: 'project-1',
    parentId: null,
    assigneeId: null,
    title: 'GitHub OAuth 연동',
    status: 'NOT_STARTED',
    progressRate: 0,
    createdAt: new Date('2026-09-27T00:00:00Z'),
    updatedAt: new Date('2026-09-27T00:00:00Z'),
    ...overrides,
  }) as Task;

const linkFixture = (overrides: Partial<GithubLink> = {}): GithubLink =>
  ({
    id: 'link-1',
    projectId: 'project-1',
    taskId: 'task-1',
    issuePrNumber: 12,
    type: 'ISSUE',
    state: 'OPEN',
    lastSyncedAt: null,
    createdAt: new Date('2026-09-30T00:00:00Z'),
    updatedAt: new Date('2026-09-30T00:00:00Z'),
    ...overrides,
  }) as GithubLink;

const inputFixture = (overrides: Partial<CreateGithubLinkInput> = {}): CreateGithubLinkInput => ({
  projectId: 'project-1',
  taskId: 'task-1',
  issuePrNumber: 12,
  type: GithubLinkType.ISSUE,
  state: GithubLinkState.OPEN,
  ...overrides,
});

describe('GithubLinkService', () => {
  let prisma: {
    project: { findUnique: jest.Mock };
    task: { findUnique: jest.Mock };
    githubLink: { create: jest.Mock; findMany: jest.Mock };
  };
  let service: GithubLinkService;

  beforeEach(() => {
    prisma = {
      project: { findUnique: jest.fn() },
      task: { findUnique: jest.fn() },
      githubLink: {
        create: jest.fn(({ data }) =>
          Promise.resolve({
            id: 'link-1',
            lastSyncedAt: null,
            createdAt: new Date('2026-09-30T00:00:00Z'),
            updatedAt: new Date('2026-09-30T00:00:00Z'),
            ...data,
          } as GithubLink),
        ),
        findMany: jest.fn(),
      },
    };

    prisma.project.findUnique.mockResolvedValue(projectFixture());
    prisma.task.findUnique.mockResolvedValue(taskFixture());

    // 저장·조회 로직만 검증하므로 권한·GitHub 의존성은 쓰지 않는다(매핑 API는 github-link.mapping.spec.ts)
    service = new GithubLinkService(
      prisma as unknown as PrismaService,
      {} as ProjectAccessService,
      {} as GithubService,
    );
  });

  describe('createLink', () => {
    it('Task와 Issue 매핑을 저장한다', async () => {
      const link = await service.createLink(inputFixture());

      expect(prisma.githubLink.create).toHaveBeenCalledWith({
        data: {
          projectId: 'project-1',
          taskId: 'task-1',
          issuePrNumber: 12,
          type: GithubLinkType.ISSUE,
          state: GithubLinkState.OPEN,
        },
      });
      expect(link).toMatchObject({ id: 'link-1', taskId: 'task-1', issuePrNumber: 12 });
    });

    it('PR 매핑도 동일하게 저장한다', async () => {
      await service.createLink(
        inputFixture({ issuePrNumber: 34, type: GithubLinkType.PR, state: GithubLinkState.MERGED }),
      );

      expect(prisma.githubLink.create.mock.calls[0][0].data).toMatchObject({
        issuePrNumber: 34,
        type: GithubLinkType.PR,
        state: GithubLinkState.MERGED,
      });
    });

    it('taskId가 없으면 Task 조회 없이 taskId를 null로 저장한다', async () => {
      await service.createLink(inputFixture({ taskId: undefined }));

      expect(prisma.task.findUnique).not.toHaveBeenCalled();
      expect(prisma.githubLink.create.mock.calls[0][0].data.taskId).toBeNull();
    });

    it('아직 동기화 전이므로 lastSyncedAt은 지정하지 않는다', async () => {
      await service.createLink(inputFixture());

      expect(prisma.githubLink.create.mock.calls[0][0].data).not.toHaveProperty('lastSyncedAt');
    });

    it('존재하지 않는 프로젝트는 PROJECT_NOT_FOUND로 거부한다', async () => {
      prisma.project.findUnique.mockResolvedValue(null);

      await expect(
        service.createLink(inputFixture({ projectId: 'missing-project' })),
      ).rejects.toMatchObject({
        response: { errorCode: ErrorCode.PROJECT_NOT_FOUND, message: expect.any(String) },
      });

      expect(prisma.githubLink.create).not.toHaveBeenCalled();
    });

    it('존재하지 않는 Task는 TASK_NOT_FOUND로 거부한다', async () => {
      prisma.task.findUnique.mockResolvedValue(null);

      await expect(
        service.createLink(inputFixture({ taskId: 'missing-task' })),
      ).rejects.toMatchObject({
        response: { errorCode: ErrorCode.TASK_NOT_FOUND, message: expect.any(String) },
      });

      expect(prisma.githubLink.create).not.toHaveBeenCalled();
    });

    it('다른 프로젝트에 속한 Task는 VALIDATION_ERROR로 거부한다', async () => {
      prisma.task.findUnique.mockResolvedValue(taskFixture({ projectId: 'project-2' }));

      await expect(service.createLink(inputFixture())).rejects.toMatchObject({
        response: { errorCode: ErrorCode.VALIDATION_ERROR, message: expect.any(String) },
      });

      expect(prisma.githubLink.create).not.toHaveBeenCalled();
    });

    it.each([0, -1, 1.5, Number.NaN])(
      'Issue/PR 번호가 양의 정수가 아니면(%p) DB 조회 없이 VALIDATION_ERROR로 거부한다',
      async (issuePrNumber) => {
        await expect(service.createLink(inputFixture({ issuePrNumber }))).rejects.toMatchObject({
          response: { errorCode: ErrorCode.VALIDATION_ERROR, message: expect.any(String) },
        });

        expect(prisma.project.findUnique).not.toHaveBeenCalled();
        expect(prisma.githubLink.create).not.toHaveBeenCalled();
      },
    );

    it('정의되지 않은 type은 VALIDATION_ERROR로 거부한다', async () => {
      await expect(
        service.createLink(inputFixture({ type: 'COMMIT' as GithubLinkType })),
      ).rejects.toMatchObject({
        response: { errorCode: ErrorCode.VALIDATION_ERROR, message: expect.any(String) },
      });

      expect(prisma.githubLink.create).not.toHaveBeenCalled();
    });

    it('정의되지 않은 state는 VALIDATION_ERROR로 거부한다', async () => {
      await expect(
        service.createLink(inputFixture({ state: 'DRAFT' as GithubLinkState })),
      ).rejects.toMatchObject({
        response: { errorCode: ErrorCode.VALIDATION_ERROR, message: expect.any(String) },
      });

      expect(prisma.githubLink.create).not.toHaveBeenCalled();
    });
  });

  describe('findLinksByProject', () => {
    it('프로젝트에 저장된 GithubLink 목록을 그대로 반환한다', async () => {
      const links = [
        linkFixture(),
        linkFixture({ id: 'link-2', taskId: null, issuePrNumber: 34, type: 'PR', state: 'MERGED' }),
      ];
      prisma.githubLink.findMany.mockResolvedValue(links);

      await expect(service.findLinksByProject('project-1')).resolves.toEqual(links);
    });

    it('매핑이 하나도 없으면 빈 배열을 반환한다', async () => {
      prisma.githubLink.findMany.mockResolvedValue([]);

      await expect(service.findLinksByProject('project-1')).resolves.toEqual([]);
    });

    it('존재하지 않는 프로젝트는 PROJECT_NOT_FOUND로 거부하고 매핑을 조회하지 않는다', async () => {
      prisma.project.findUnique.mockResolvedValue(null);

      await expect(service.findLinksByProject('missing-project')).rejects.toMatchObject({
        response: { errorCode: ErrorCode.PROJECT_NOT_FOUND, message: expect.any(String) },
      });

      expect(prisma.githubLink.findMany).not.toHaveBeenCalled();
    });

    it('요청한 projectId의 매핑만 조회한다', async () => {
      prisma.githubLink.findMany.mockResolvedValue([]);

      await service.findLinksByProject('project-42');

      expect(prisma.project.findUnique).toHaveBeenCalledWith({ where: { id: 'project-42' } });
      expect(prisma.githubLink.findMany).toHaveBeenCalledWith({
        where: { projectId: 'project-42' },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
    });
  });

  describe('findLinksByTask', () => {
    it('Task에 연결된 GithubLink 목록을 그대로 반환한다', async () => {
      const links = [
        linkFixture(),
        linkFixture({ id: 'link-2', issuePrNumber: 34, type: 'PR', state: 'MERGED' }),
      ];
      prisma.githubLink.findMany.mockResolvedValue(links);

      await expect(service.findLinksByTask('project-1', 'task-1')).resolves.toEqual(links);
    });

    it('매핑이 하나도 없으면 빈 배열을 반환한다', async () => {
      prisma.githubLink.findMany.mockResolvedValue([]);

      await expect(service.findLinksByTask('project-1', 'task-1')).resolves.toEqual([]);
    });

    it('존재하지 않는 프로젝트는 PROJECT_NOT_FOUND로 거부하고 매핑을 조회하지 않는다', async () => {
      prisma.project.findUnique.mockResolvedValue(null);

      await expect(service.findLinksByTask('missing-project', 'task-1')).rejects.toMatchObject({
        response: { errorCode: ErrorCode.PROJECT_NOT_FOUND, message: expect.any(String) },
      });

      expect(prisma.githubLink.findMany).not.toHaveBeenCalled();
    });

    it('존재하지 않는 Task는 TASK_NOT_FOUND로 거부하고 매핑을 조회하지 않는다', async () => {
      prisma.task.findUnique.mockResolvedValue(null);

      await expect(service.findLinksByTask('project-1', 'missing-task')).rejects.toMatchObject({
        response: { errorCode: ErrorCode.TASK_NOT_FOUND, message: expect.any(String) },
      });

      expect(prisma.githubLink.findMany).not.toHaveBeenCalled();
    });

    it('다른 프로젝트에 속한 Task는 VALIDATION_ERROR로 거부하고 매핑을 조회하지 않는다', async () => {
      prisma.task.findUnique.mockResolvedValue(taskFixture({ projectId: 'project-2' }));

      await expect(service.findLinksByTask('project-1', 'task-1')).rejects.toMatchObject({
        response: { errorCode: ErrorCode.VALIDATION_ERROR, message: expect.any(String) },
      });

      expect(prisma.githubLink.findMany).not.toHaveBeenCalled();
    });

    it('요청한 projectId와 taskId에 연결된 매핑만 조회한다', async () => {
      prisma.task.findUnique.mockResolvedValue(
        taskFixture({ id: 'task-7', projectId: 'project-42' }),
      );
      prisma.githubLink.findMany.mockResolvedValue([]);

      await service.findLinksByTask('project-42', 'task-7');

      expect(prisma.project.findUnique).toHaveBeenCalledWith({ where: { id: 'project-42' } });
      expect(prisma.task.findUnique).toHaveBeenCalledWith({ where: { id: 'task-7' } });
      expect(prisma.githubLink.findMany).toHaveBeenCalledWith({
        where: { projectId: 'project-42', taskId: 'task-7' },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
    });
  });
});
