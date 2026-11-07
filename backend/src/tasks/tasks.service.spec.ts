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

    it('insertTaskTree로 옮긴 뒤에도 트랜잭션을 옵션 없이 한 번 열고, 생성 순서(부모 → 자식, 형제 순) 그대로 Task를 돌려준다', async () => {
      const tasks: TaskNode[] = [
        {
          title: 'A',
          children: [
            { title: 'A-1', children: [{ title: 'A-1-a', children: [] }] },
            { title: 'A-2', children: [] },
          ],
        },
        { title: 'B', children: [] },
      ];

      const created = await service.createTaskTree('project-1', tasks);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.$transaction.mock.calls[0]).toHaveLength(1);
      expect(created.map((task) => task.title)).toEqual(['A', 'A-1', 'A-1-a', 'A-2', 'B']);
      expect(prisma.task.create.mock.calls.map(([args]) => args)).toEqual([
        { data: { projectId: 'project-1', parentId: null, title: 'A' } },
        { data: { projectId: 'project-1', parentId: created[0].id, title: 'A-1' } },
        { data: { projectId: 'project-1', parentId: created[1].id, title: 'A-1-a' } },
        { data: { projectId: 'project-1', parentId: created[0].id, title: 'A-2' } },
        { data: { projectId: 'project-1', parentId: null, title: 'B' } },
      ]);
    });
  });

  describe('insertTaskTree', () => {
    type DraftNode = { title: string; issueNumbers: number[]; children: DraftNode[] };

    it('호출하는 쪽이 넘긴 트랜잭션 클라이언트로 저장하고 직접 트랜잭션을 열지 않는다', async () => {
      const tx = { task: { create: jest.fn(({ data }) => Promise.resolve(taskFixture(data))) } };

      await service.insertTaskTree(tx as never, 'project-1', [{ title: '작업', children: [] }]);

      expect(tx.task.create).toHaveBeenCalledWith({
        data: { projectId: 'project-1', parentId: null, title: '작업' },
      });
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.task.create).not.toHaveBeenCalled();
    });

    it('입력 노드(추가 필드 포함)와 생성된 Task를 생성 순서대로 짝지어 돌려준다', async () => {
      const child: DraftNode = { title: 'OAuth 콜백', issueNumbers: [12], children: [] };
      const root: DraftNode = { title: '인증', issueNumbers: [], children: [child] };
      const other: DraftNode = { title: '문서', issueNumbers: [20], children: [] };

      const inserted = await service.insertTaskTree(prisma as never, 'project-1', [root, other]);

      expect(inserted.map(({ node }) => node)).toEqual([root, child, other]);
      expect(inserted[0].node).toBe(root);
      expect(inserted[1].node).toBe(child);
      expect(inserted[1].task.parentId).toBe(inserted[0].task.id);
      expect(inserted[2].task.parentId).toBeNull();
      // 추가 필드(issueNumbers)는 Task에 저장하지 않는다
      for (const [{ data }] of prisma.task.create.mock.calls) {
        expect(Object.keys(data).sort()).toEqual(['parentId', 'projectId', 'title']);
      }
    });

    it('createTaskTree와 같이 깊이가 5단계를 넘으면 TASK_TREE_TOO_DEEP다', async () => {
      let node: TaskNode = { title: '6단계', children: [] };
      for (let depth = 5; depth >= 1; depth -= 1) node = { title: `${depth}단계`, children: [node] };

      await expect(service.insertTaskTree(prisma as never, 'project-1', [node])).rejects.toMatchObject({
        response: { errorCode: ErrorCode.TASK_TREE_TOO_DEEP },
      });
    });
  });
});
