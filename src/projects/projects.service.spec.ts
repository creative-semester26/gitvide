import { Project, Task } from '@prisma/client';
import { AiRateLimiterService } from '../ai/ai-rate-limiter.service';
import { AiService, TaskTree } from '../ai/ai.service';
import { ErrorCode } from '../common/constants/error-code';
import { PrismaService } from '../prisma/prisma.service';
import { TasksService } from '../tasks/tasks.service';
import { ProjectsService } from './projects.service';

const projectFixture = (overrides: Partial<Project> = {}): Project =>
  ({
    id: 'project-1',
    ownerId: 'user-1',
    name: '테스트 프로젝트',
    description: null,
    visibility: 'PRIVATE',
    repositoryFullName: null,
    createdAt: new Date('2026-09-27T00:00:00Z'),
    updatedAt: new Date('2026-09-27T00:00:00Z'),
    ...overrides,
  }) as Project;

const taskTreeFixture: TaskTree = {
  tasks: [{ title: '사용자 인증 구현', children: [{ title: 'GitHub OAuth 연동', children: [] }] }],
};

describe('ProjectsService', () => {
  let prisma: { project: { findUnique: jest.Mock } };
  let aiService: jest.Mocked<Pick<AiService, 'generateTaskTree'>>;
  let tasksService: jest.Mocked<Pick<TasksService, 'createTaskTree'>>;
  let aiRateLimiter: jest.Mocked<Pick<AiRateLimiterService, 'consume'>>;
  let service: ProjectsService;

  beforeEach(() => {
    prisma = { project: { findUnique: jest.fn() } };
    aiService = { generateTaskTree: jest.fn() };
    tasksService = { createTaskTree: jest.fn() };
    aiRateLimiter = { consume: jest.fn() };

    prisma.project.findUnique.mockResolvedValue(projectFixture());
    aiService.generateTaskTree.mockResolvedValue(taskTreeFixture);
    tasksService.createTaskTree.mockResolvedValue([] as Task[]);

    service = new ProjectsService(
      prisma as unknown as PrismaService,
      aiService as unknown as AiService,
      tasksService as unknown as TasksService,
      aiRateLimiter as unknown as AiRateLimiterService,
    );
  });

  describe('generateTaskTree', () => {
    it('빈 설명은 AI를 호출하지 않고 VALIDATION_ERROR로 거부한다', async () => {
      await expect(service.generateTaskTree('project-1', '   ', 'user-1')).rejects.toMatchObject({
        response: { errorCode: ErrorCode.VALIDATION_ERROR, message: expect.any(String) },
      });

      expect(aiService.generateTaskTree).not.toHaveBeenCalled();
      expect(aiRateLimiter.consume).not.toHaveBeenCalled();
    });

    it('존재하지 않는 프로젝트는 PROJECT_NOT_FOUND로 거부하고 AI를 호출하지 않는다', async () => {
      prisma.project.findUnique.mockResolvedValue(null);

      await expect(
        service.generateTaskTree('missing-project', '설명', 'user-1'),
      ).rejects.toMatchObject({
        response: { errorCode: ErrorCode.PROJECT_NOT_FOUND, message: expect.any(String) },
      });

      expect(aiService.generateTaskTree).not.toHaveBeenCalled();
    });

    it('사용자별 AI 호출 제한을 확인한 뒤 AI를 호출한다', async () => {
      await service.generateTaskTree('project-1', '설명', 'user-1');

      expect(aiRateLimiter.consume).toHaveBeenCalledWith('user-1');
    });

    it('AI 호출 제한을 초과하면 AI를 호출하지 않고 그대로 전파한다', async () => {
      aiRateLimiter.consume.mockImplementation(() => {
        throw new Error('rate limited');
      });

      await expect(service.generateTaskTree('project-1', '설명', 'user-1')).rejects.toThrow(
        'rate limited',
      );

      expect(aiService.generateTaskTree).not.toHaveBeenCalled();
    });

    it('AI가 생성한 Task Tree를 TasksService로 저장한다', async () => {
      await service.generateTaskTree('project-1', '설명', 'user-1');

      expect(tasksService.createTaskTree).toHaveBeenCalledWith('project-1', taskTreeFixture.tasks);
    });

    it('기존 응답 형식과 동일하게 TaskTree를 그대로 반환한다', async () => {
      const result = await service.generateTaskTree('project-1', '설명', 'user-1');

      expect(result).toEqual(taskTreeFixture);
    });
  });
});
