import { Task } from '@prisma/client';
import { TaskNode } from '../ai/ai.service';
import { ErrorCode } from '../common/constants/error-code';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { TasksService } from './tasks.service';

const taskFixture = (overrides: Partial<Task> = {}): Task =>
  ({
    id: `task-${Math.random().toString(36).slice(2, 8)}`,
    projectId: 'project-1',
    parentId: null,
    assigneeId: null,
    title: 'untitled',
    status: 'NOT_STARTED',
    progressRate: 0,
    createdAt: new Date('2026-09-27T00:00:00Z'),
    updatedAt: new Date('2026-09-27T00:00:00Z'),
    ...overrides,
  }) as Task;

describe('TasksService', () => {
  let prisma: {
    task: { create: jest.Mock };
    $transaction: jest.Mock;
  };
  let service: TasksService;

  beforeEach(() => {
    prisma = {
      task: {
        create: jest.fn(({ data }) => Promise.resolve(taskFixture(data))),
      },
      // 실제 Prisma의 interactive transaction처럼, 콜백에 tx(=prisma 자신)를 넘겨서 실행한다.
      $transaction: jest.fn((callback: (tx: unknown) => Promise<unknown>) => callback(prisma)),
    };

    service = new TasksService(
      prisma as unknown as PrismaService,
      {} as ProjectAccessService,
    );
  });

  describe('createTaskTree', () => {
    it('최상위 노드는 parentId를 null로 저장한다', async () => {
      const tasks: TaskNode[] = [{ title: '루트 작업', children: [] }];

      await service.createTaskTree('project-1', tasks);

      expect(prisma.task.create).toHaveBeenCalledWith({
        data: { projectId: 'project-1', parentId: null, title: '루트 작업' },
      });
    });

    it('자식 노드는 방금 생성된 부모의 id를 parentId로 사용한다', async () => {
      const tasks: TaskNode[] = [
        {
          title: '사용자 인증 구현',
          children: [{ title: 'GitHub OAuth 연동', children: [] }],
        },
      ];

      const created = await service.createTaskTree('project-1', tasks);

      expect(created).toHaveLength(2);
      const parent = created.find((task) => task.title === '사용자 인증 구현')!;
      const child = created.find((task) => task.title === 'GitHub OAuth 연동')!;

      expect(parent.parentId).toBeNull();
      expect(child.parentId).toBe(parent.id);
    });

    it('모든 Task에 projectId를 채운다', async () => {
      const tasks: TaskNode[] = [
        {
          title: '프로젝트 관리 구현',
          children: [{ title: '프로젝트 생성', children: [] }],
        },
      ];

      const created = await service.createTaskTree('project-42', tasks);

      expect(created.every((task) => task.projectId === 'project-42')).toBe(true);
    });

    it('AI가 title/children 외에 status/progressRate/assigneeId를 지정할 수 없다', async () => {
      const tasks: TaskNode[] = [{ title: '작업', children: [] }];

      await service.createTaskTree('project-1', tasks);

      const { data } = prisma.task.create.mock.calls[0][0];
      expect(data).not.toHaveProperty('status');
      expect(data).not.toHaveProperty('progressRate');
      expect(data).not.toHaveProperty('assigneeId');
    });

    it('트리 깊이가 허용 범위를 넘으면 TASK_TREE_TOO_DEEP로 거부한다', async () => {
      // 6단계 깊이의 트리를 만든다 (허용 최대 깊이 5 초과).
      let node: TaskNode = { title: '6단계', children: [] };
      for (let depth = 5; depth >= 1; depth -= 1) {
        node = { title: `${depth}단계`, children: [node] };
      }

      await expect(service.createTaskTree('project-1', [node])).rejects.toMatchObject({
        response: { errorCode: ErrorCode.TASK_TREE_TOO_DEEP, message: expect.any(String) },
      });
    });

    it('허용 최대 깊이(5단계)까지는 정상적으로 저장한다', async () => {
      let node: TaskNode = { title: '5단계', children: [] };
      for (let depth = 4; depth >= 1; depth -= 1) {
        node = { title: `${depth}단계`, children: [node] };
      }

      const created = await service.createTaskTree('project-1', [node]);

      expect(created).toHaveLength(5);
    });

    it('빈 tasks 배열을 넘기면 아무 것도 생성하지 않는다', async () => {
      const created = await service.createTaskTree('project-1', []);

      expect(created).toEqual([]);
      expect(prisma.task.create).not.toHaveBeenCalled();
    });
  });
});
