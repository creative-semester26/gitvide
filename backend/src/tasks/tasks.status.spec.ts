import { MemberRole, TaskStatus } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { createFakeTaskPrisma, FakeTask } from './fixtures/fake-task-prisma';
import { TasksService } from './tasks.service';

describe('TasksService - Task 상태 관리', () => {
  let prisma: ReturnType<typeof createFakeTaskPrisma>;
  let service: TasksService;

  const statusOf = (id: string) =>
    prisma.tasks.find((task: FakeTask) => task.id === id)?.status as TaskStatus;

  const setStatus = (id: string, status: TaskStatus) =>
    service.updateStatus('project-1', id, { status }, 'user-1');

  /** 루트 → 자식 → 손자 3단계 Task를 만든다. */
  const createFamily = async () => {
    const root = await service.create('project-1', { title: '루트' }, 'user-1');
    const child = await service.create('project-1', { title: '자식', parentId: root.id }, 'user-1');
    const grandchild = await service.create(
      'project-1',
      { title: '손자', parentId: child.id },
      'user-1',
    );
    return { root, child, grandchild };
  };

  beforeEach(() => {
    prisma = createFakeTaskPrisma();
    service = new TasksService(prisma as PrismaService, {
      requireMember: jest.fn().mockResolvedValue(MemberRole.MEMBER),
      requireAdmin: jest.fn().mockResolvedValue(MemberRole.ADMIN),
    } as unknown as ProjectAccessService);
  });

  describe('상태 전이 규칙', () => {
    it('NOT_STARTED → IN_PROGRESS → DONE 순서로 바꿀 수 있다', async () => {
      const task = await service.create('project-1', { title: '작업' }, 'user-1');

      await setStatus(task.id, TaskStatus.IN_PROGRESS);
      const result = await setStatus(task.id, TaskStatus.DONE);

      expect(result.task.status).toBe(TaskStatus.DONE);
    });

    it('완료된 Task는 IN_PROGRESS로 다시 열 수 있다', async () => {
      const task = await service.create('project-1', { title: '작업' }, 'user-1');
      await setStatus(task.id, TaskStatus.DONE);

      const result = await setStatus(task.id, TaskStatus.IN_PROGRESS);

      expect(result.task.status).toBe(TaskStatus.IN_PROGRESS);
    });

    it('DONE → NOT_STARTED는 TASK_INVALID_STATUS_TRANSITION으로 거부한다', async () => {
      const task = await service.create('project-1', { title: '작업' }, 'user-1');
      await setStatus(task.id, TaskStatus.DONE);

      await expect(setStatus(task.id, TaskStatus.NOT_STARTED)).rejects.toMatchObject({
        response: { errorCode: ErrorCode.TASK_INVALID_STATUS_TRANSITION },
      });
      expect(statusOf(task.id)).toBe(TaskStatus.DONE);
    });

    it('정의되지 않은 상태 값은 VALIDATION_ERROR로 거부한다', async () => {
      const task = await service.create('project-1', { title: '작업' }, 'user-1');

      await expect(setStatus(task.id, 'BLOCKED' as TaskStatus)).rejects.toMatchObject({
        response: { errorCode: ErrorCode.VALIDATION_ERROR },
      });
    });

    it('같은 상태로 바꾸는 요청은 아무것도 갱신하지 않는다', async () => {
      const task = await service.create('project-1', { title: '작업' }, 'user-1');
      prisma.task.update.mockClear();

      const result = await setStatus(task.id, TaskStatus.NOT_STARTED);

      expect(result).toMatchObject({ task: { id: task.id }, changedAncestors: [] });
      expect(prisma.task.update).not.toHaveBeenCalled();
    });

    it('일반 수정 API로 status를 보내면 거부한다', async () => {
      const task = await service.create('project-1', { title: '작업' }, 'user-1');

      await expect(
        service.update('project-1', task.id, { status: TaskStatus.DONE } as any, 'user-1'),
      ).rejects.toMatchObject({ response: { errorCode: ErrorCode.VALIDATION_ERROR } });
    });
  });

  describe('하위 Task와의 관계', () => {
    it('하위 Task가 모두 끝나지 않았으면 DONE으로 바꿀 수 없다', async () => {
      const { root } = await createFamily();

      await expect(setStatus(root.id, TaskStatus.DONE)).rejects.toMatchObject({
        response: { errorCode: ErrorCode.TASK_CHILDREN_NOT_DONE },
      });
    });

    it('하위 Task를 시작하면 NOT_STARTED인 상위 Task들이 모두 IN_PROGRESS가 된다', async () => {
      const { root, child, grandchild } = await createFamily();

      const result = await setStatus(grandchild.id, TaskStatus.IN_PROGRESS);

      expect(result.changedAncestors).toEqual([
        { id: child.id, status: TaskStatus.IN_PROGRESS },
        { id: root.id, status: TaskStatus.IN_PROGRESS },
      ]);
      expect(statusOf(root.id)).toBe(TaskStatus.IN_PROGRESS);
    });

    it('하위 Task를 모두 끝내도 상위 Task를 자동으로 DONE 처리하지 않는다', async () => {
      const { root, child, grandchild } = await createFamily();

      await setStatus(grandchild.id, TaskStatus.DONE);

      expect(statusOf(child.id)).toBe(TaskStatus.IN_PROGRESS);
      expect(statusOf(root.id)).toBe(TaskStatus.IN_PROGRESS);
    });

    it('하위 Task를 다시 열면 DONE이던 상위 Task들도 IN_PROGRESS로 다시 열린다', async () => {
      const { root, child, grandchild } = await createFamily();
      await setStatus(grandchild.id, TaskStatus.DONE);
      await setStatus(child.id, TaskStatus.DONE);
      await setStatus(root.id, TaskStatus.DONE);

      const result = await setStatus(grandchild.id, TaskStatus.IN_PROGRESS);

      expect(result.changedAncestors.map((change) => change.id)).toEqual([child.id, root.id]);
      expect(statusOf(root.id)).toBe(TaskStatus.IN_PROGRESS);
    });

    it('완료된 Task 밑에 새 Task를 추가하면 상위 Task가 다시 열린다', async () => {
      const task = await service.create('project-1', { title: '작업' }, 'user-1');
      await setStatus(task.id, TaskStatus.DONE);

      const created = await service.create(
        'project-1',
        { title: '추가 작업', parentId: task.id },
        'user-1',
      );

      expect(statusOf(task.id)).toBe(TaskStatus.IN_PROGRESS);
      expect(created.changedAncestors).toEqual([
        { id: task.id, status: TaskStatus.IN_PROGRESS },
      ]);
    });

    it('상위 상태가 바뀌지 않는 생성·수정은 changedAncestors가 빈 배열이다', async () => {
      const root = await service.create('project-1', { title: '루트' }, 'user-1');
      const child = await service.create('project-1', { title: '자식', parentId: root.id }, 'user-1');

      const renamed = await service.update('project-1', child.id, { title: '새 제목' }, 'user-1');

      expect(root.changedAncestors).toEqual([]);
      expect(child.changedAncestors).toEqual([]);
      expect(renamed.changedAncestors).toEqual([]);
    });

    it('미완료 Task를 완료된 Task 밑으로 옮기면 새 상위 Task가 다시 열린다', async () => {
      const done = await service.create('project-1', { title: '완료된 작업' }, 'user-1');
      await setStatus(done.id, TaskStatus.DONE);
      const todo = await service.create('project-1', { title: '할 일' }, 'user-1');

      const moved = await service.update('project-1', todo.id, { parentId: done.id }, 'user-1');

      expect(statusOf(done.id)).toBe(TaskStatus.IN_PROGRESS);
      expect(moved.changedAncestors).toEqual([{ id: done.id, status: TaskStatus.IN_PROGRESS }]);
    });
  });
});
