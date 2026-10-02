import { ForbiddenException } from '@nestjs/common';
import { MemberRole, TaskStatus } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { TasksService } from './tasks.service';

interface FakeTask {
  id: string;
  projectId: string;
  parentId: string | null;
  assigneeId: string | null;
  title: string;
  status: TaskStatus;
  progressRate: number;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * 트리 깊이·순환 검사는 여러 번의 조회 결과에 의존하므로, 호출 인자만 확인하는 mock 대신
 * 서비스가 쓰는 Prisma 메서드만 흉내 낸 메모리 저장소로 실제 동작을 검증한다.
 */
const createFakePrisma = () => {
  const tasks: FakeTask[] = [];
  let sequence = 0;

  const matches = (task: FakeTask, where: any = {}) =>
    Object.entries(where).every(([key, condition]) => {
      const value = (task as any)[key];
      if (condition && typeof condition === 'object' && 'in' in (condition as any)) {
        return (condition as { in: unknown[] }).in.includes(value);
      }
      return value === condition;
    });

  const prisma: any = {
    tasks,
    task: {
      create: jest.fn(({ data }) => {
        sequence += 1;
        const task: FakeTask = {
          id: `task-${sequence}`,
          parentId: null,
          assigneeId: null,
          status: TaskStatus.NOT_STARTED,
          progressRate: 0,
          createdAt: new Date(Date.UTC(2026, 9, 1, 0, 0, sequence)),
          updatedAt: new Date(Date.UTC(2026, 9, 1, 0, 0, sequence)),
          ...data,
        };
        tasks.push(task);
        return Promise.resolve({ ...task });
      }),
      findMany: jest.fn(({ where }) =>
        Promise.resolve(tasks.filter((task) => matches(task, where)).map((task) => ({ ...task }))),
      ),
      findFirst: jest.fn(({ where }) =>
        Promise.resolve(tasks.find((task) => matches(task, where)) ?? null),
      ),
      findUnique: jest.fn(({ where }) =>
        Promise.resolve(tasks.find((task) => task.id === where.id) ?? null),
      ),
      update: jest.fn(({ where, data }) => {
        const task = tasks.find((item) => item.id === where.id)!;
        Object.assign(task, data);
        return Promise.resolve({ ...task });
      }),
      deleteMany: jest.fn(({ where }) => {
        const removed = tasks.filter((task) => matches(task, where));
        removed.forEach((task) => tasks.splice(tasks.indexOf(task), 1));
        return Promise.resolve({ count: removed.length });
      }),
    },
    githubLink: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
    project: { count: jest.fn().mockResolvedValue(1) },
  };
  prisma.$transaction = jest.fn((callback: (tx: unknown) => Promise<unknown>) => callback(prisma));
  return prisma;
};

describe('TasksService - Task CRUD', () => {
  let prisma: ReturnType<typeof createFakePrisma>;
  let access: { requireMember: jest.Mock; requireAdmin: jest.Mock };
  let service: TasksService;

  /** 1단계부터 depth단계까지 한 줄로 이어진 Task를 만들고 가장 깊은 Task를 돌려준다. */
  const createChain = async (depth: number) => {
    let parentId: string | null = null;
    let last = null as Awaited<ReturnType<TasksService['create']>> | null;
    for (let level = 1; level <= depth; level += 1) {
      last = await service.create('project-1', { title: `${level}단계`, parentId }, 'user-1');
      parentId = last.id;
    }
    return last!;
  };

  beforeEach(() => {
    prisma = createFakePrisma();
    access = {
      requireMember: jest.fn().mockResolvedValue(MemberRole.MEMBER),
      requireAdmin: jest.fn().mockResolvedValue(MemberRole.ADMIN),
    };
    service = new TasksService(
      prisma as PrismaService,
      access as unknown as ProjectAccessService,
    );
  });

  describe('create', () => {
    it('제목 공백을 제거하고 최상위 Task로 저장한다', async () => {
      const task = await service.create('project-1', { title: '  로그인 구현  ' }, 'user-1');

      expect(access.requireMember).toHaveBeenCalledWith('project-1', 'user-1');
      expect(task).toMatchObject({ projectId: 'project-1', parentId: null, title: '로그인 구현' });
    });

    it('빈 제목은 VALIDATION_ERROR로 거부한다', async () => {
      await expect(service.create('project-1', { title: '   ' }, 'user-1')).rejects.toMatchObject({
        response: { errorCode: ErrorCode.VALIDATION_ERROR },
      });
      expect(prisma.task.create).not.toHaveBeenCalled();
    });

    it('비멤버는 Task를 만들 수 없다', async () => {
      access.requireMember.mockRejectedValue(
        new ForbiddenException({ errorCode: ErrorCode.PROJECT_ACCESS_DENIED }),
      );

      await expect(service.create('project-1', { title: '작업' }, 'outsider')).rejects.toMatchObject({
        response: { errorCode: ErrorCode.PROJECT_ACCESS_DENIED },
      });
      expect(prisma.task.create).not.toHaveBeenCalled();
    });

    it('다른 프로젝트의 Task를 상위로 지정하면 TASK_PARENT_INVALID로 거부한다', async () => {
      const other = await service.create('project-2', { title: '다른 프로젝트' }, 'user-1');

      await expect(
        service.create('project-1', { title: '작업', parentId: other.id }, 'user-1'),
      ).rejects.toMatchObject({ response: { errorCode: ErrorCode.TASK_PARENT_INVALID } });
    });

    it('최대 깊이(5단계) 아래에 Task를 추가하면 TASK_TREE_TOO_DEEP로 거부한다', async () => {
      const deepest = await createChain(5);

      await expect(
        service.create('project-1', { title: '6단계', parentId: deepest.id }, 'user-1'),
      ).rejects.toMatchObject({ response: { errorCode: ErrorCode.TASK_TREE_TOO_DEEP } });
    });

    it('프로젝트 멤버가 아닌 사용자를 담당자로 지정하면 TASK_ASSIGNEE_NOT_MEMBER로 거부한다', async () => {
      prisma.project.count.mockResolvedValue(0);

      await expect(
        service.create('project-1', { title: '작업', assigneeId: 'outsider' }, 'user-1'),
      ).rejects.toMatchObject({ response: { errorCode: ErrorCode.TASK_ASSIGNEE_NOT_MEMBER } });
    });
  });

  describe('findTree', () => {
    it('평면 row를 부모-자식 트리로 조립한다', async () => {
      const root = await service.create('project-1', { title: '루트' }, 'user-1');
      const child = await service.create('project-1', { title: '자식', parentId: root.id }, 'user-1');
      await service.create('project-1', { title: '손자', parentId: child.id }, 'user-1');
      await service.create('project-1', { title: '두 번째 루트' }, 'user-1');

      const tree = await service.findTree('project-1', 'user-1');

      expect(tree.map((node) => node.title)).toEqual(['루트', '두 번째 루트']);
      expect(tree[0].children[0].title).toBe('자식');
      expect(tree[0].children[0].children[0].title).toBe('손자');
    });
  });

  describe('findOne', () => {
    it('다른 프로젝트의 Task id로 조회하면 TASK_NOT_FOUND를 반환한다', async () => {
      const task = await service.create('project-2', { title: '작업' }, 'user-1');

      await expect(service.findOne('project-1', task.id, 'user-1')).rejects.toMatchObject({
        response: { errorCode: ErrorCode.TASK_NOT_FOUND },
      });
    });
  });

  describe('update', () => {
    it('제목과 담당자를 수정한다', async () => {
      const task = await service.create('project-1', { title: '작업' }, 'user-1');

      const updated = await service.update(
        'project-1',
        task.id,
        { title: '수정된 작업', assigneeId: 'user-2' },
        'user-1',
      );

      expect(updated).toMatchObject({ title: '수정된 작업', assigneeId: 'user-2' });
    });

    it('수정할 필드가 없으면 VALIDATION_ERROR로 거부한다', async () => {
      const task = await service.create('project-1', { title: '작업' }, 'user-1');

      await expect(service.update('project-1', task.id, {}, 'user-1')).rejects.toMatchObject({
        response: { errorCode: ErrorCode.VALIDATION_ERROR },
      });
    });

    it('자신의 하위 Task 밑으로 옮기면 순환이 생기므로 거부한다', async () => {
      const root = await service.create('project-1', { title: '루트' }, 'user-1');
      const child = await service.create('project-1', { title: '자식', parentId: root.id }, 'user-1');

      await expect(
        service.update('project-1', root.id, { parentId: child.id }, 'user-1'),
      ).rejects.toMatchObject({ response: { errorCode: ErrorCode.TASK_PARENT_INVALID } });
    });

    it('자기 자신을 상위로 지정하면 거부한다', async () => {
      const task = await service.create('project-1', { title: '작업' }, 'user-1');

      await expect(
        service.update('project-1', task.id, { parentId: task.id }, 'user-1'),
      ).rejects.toMatchObject({ response: { errorCode: ErrorCode.TASK_PARENT_INVALID } });
    });

    it('옮긴 뒤 서브트리가 최대 깊이를 넘으면 TASK_TREE_TOO_DEEP로 거부한다', async () => {
      const deepest = await createChain(4);
      // 2단계짜리 서브트리를 4단계 Task 밑으로 옮기면 6단계가 된다.
      const subtree = await service.create('project-1', { title: '서브 루트' }, 'user-1');
      await service.create('project-1', { title: '서브 자식', parentId: subtree.id }, 'user-1');

      await expect(
        service.update('project-1', subtree.id, { parentId: deepest.id }, 'user-1'),
      ).rejects.toMatchObject({ response: { errorCode: ErrorCode.TASK_TREE_TOO_DEEP } });
    });

    it('parentId를 null로 바꾸면 최상위 Task로 옮긴다', async () => {
      const root = await service.create('project-1', { title: '루트' }, 'user-1');
      const child = await service.create('project-1', { title: '자식', parentId: root.id }, 'user-1');

      const moved = await service.update('project-1', child.id, { parentId: null }, 'user-1');

      expect(moved.parentId).toBeNull();
    });
  });

  describe('remove', () => {
    it('관리자 권한을 확인하고 하위 Task까지 함께 삭제한다', async () => {
      const root = await service.create('project-1', { title: '루트' }, 'user-1');
      const child = await service.create('project-1', { title: '자식', parentId: root.id }, 'user-1');
      await service.create('project-1', { title: '손자', parentId: child.id }, 'user-1');
      const sibling = await service.create('project-1', { title: '형제' }, 'user-1');

      const result = await service.remove('project-1', root.id, 'admin-1');

      expect(access.requireAdmin).toHaveBeenCalledWith('project-1', 'admin-1');
      expect(result).toEqual({ id: root.id, deletedCount: 3 });
      expect(prisma.tasks.map((task: FakeTask) => task.id)).toEqual([sibling.id]);
    });

    it('삭제되는 Task의 Issue/PR 매핑은 지우지 않고 taskId만 비운다', async () => {
      const root = await service.create('project-1', { title: '루트' }, 'user-1');
      const child = await service.create('project-1', { title: '자식', parentId: root.id }, 'user-1');

      await service.remove('project-1', root.id, 'admin-1');

      expect(prisma.githubLink.updateMany).toHaveBeenCalledWith({
        where: { taskId: { in: [root.id, child.id] } },
        data: { taskId: null },
      });
    });
  });
});
