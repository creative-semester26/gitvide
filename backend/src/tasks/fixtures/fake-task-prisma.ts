import { TaskStatus } from '@prisma/client';

export interface FakeTask {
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
export const createFakeTaskPrisma = () => {
  const tasks: FakeTask[] = [];
  let sequence = 0;

  const matches = (task: FakeTask, where: any = {}) =>
    Object.entries(where).every(([key, condition]) => {
      const value = (task as any)[key];
      if (condition && typeof condition === 'object' && 'in' in (condition as any)) {
        return (condition as { in: unknown[] }).in.includes(value);
      }
      if (condition && typeof condition === 'object' && 'not' in (condition as any)) {
        return value !== (condition as { not: unknown }).not;
      }
      return value === condition;
    });

  // 실제 DB처럼 조회 결과는 저장된 row와 별개의 객체여야 이후 update가 이전 조회 값을 바꾸지 않는다.
  const copy = (task: FakeTask | undefined) => (task ? { ...task } : null);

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
        Promise.resolve(copy(tasks.find((task) => matches(task, where)))),
      ),
      count: jest.fn(({ where }) =>
        Promise.resolve(tasks.filter((task) => matches(task, where)).length),
      ),
      findUnique: jest.fn(({ where }) =>
        Promise.resolve(copy(tasks.find((task) => task.id === where.id))),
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
