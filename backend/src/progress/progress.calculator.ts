import { TaskStatus } from '@prisma/client';

/** 진행률 계산에 필요한 Task 필드. 그 밖의 필드(GitHub 매핑 등)는 계산에 쓰지 않는다. */
export interface ProgressTaskInput {
  id: string;
  parentId: string | null;
  status: TaskStatus;
}

/** 리프 Task의 상태별 개수. 상위 Task는 하위의 묶음이므로 세지 않는다. */
export interface LeafStatusCounts {
  total: number;
  notStarted: number;
  inProgress: number;
  done: number;
}

/** Task 한 건의 진행률. 리프는 자기 상태로 0 또는 100, 상위 Task는 하위 리프 기준이다. */
export interface TaskProgress {
  taskId: string;
  parentId: string | null;
  isLeaf: boolean;
  /** 이 Task 아래(리프면 자기 자신)의 리프 수와 그중 완료 수 */
  leafCount: number;
  doneLeafCount: number;
  /** 0~100 정수 */
  progressRate: number;
}

export interface ProjectProgressResult {
  /** 프로젝트 전체 진행률. 0~100 정수 */
  projectProgress: number;
  leafCounts: LeafStatusCounts;
  /** 트리 순서(부모 → 자식, 형제는 입력 순서) */
  tasks: TaskProgress[];
}

/**
 * 완료 리프 비율(%)을 정수로 반올림한다. 리프가 없으면 0.
 * 프론트 calcProgress(frontend/src/lib/task-tree.ts)와 같은 식으로 계산해야 같은 데이터에서 같은 값이 나온다.
 */
export function toProgressRate(done: number, total: number): number {
  if (total === 0) return 0;
  return Math.round((done / total) * 100);
}

/**
 * 프로젝트 Task 목록(평탄 배열)으로 전체·Task별 진행률을 계산한다. DB와 GitHub을 호출하지 않는 순수 함수다.
 *
 * - 리프 = 같은 목록 안에 자식이 없는 Task. 상위 Task는 자기 상태와 상관없이 집계하지 않는다.
 * - 완료 = Task 상태가 DONE. IN_PROGRESS는 미완료로 센다(가중치 없음).
 * - 연결된 Issue/PR 상태는 보지 않는다. GitHub 상태를 Task 상태에 반영하는 일은 동기화의 몫이다.
 * - 부모가 목록에 없는 Task는 최상위로 본다(TasksService.findTree와 같은 규칙).
 */
export function calculateProjectProgress(tasks: readonly ProgressTaskInput[]): ProjectProgressResult {
  const byId = new Map<string, ProgressTaskInput>();
  for (const task of tasks) byId.set(task.id, task);

  const childrenById = new Map<string, ProgressTaskInput[]>();
  const roots: ProgressTaskInput[] = [];
  for (const task of byId.values()) {
    const parent = task.parentId ? byId.get(task.parentId) : undefined;
    if (parent) {
      const siblings = childrenById.get(parent.id) ?? [];
      siblings.push(task);
      childrenById.set(parent.id, siblings);
    } else {
      roots.push(task);
    }
  }

  const leafCounts: LeafStatusCounts = { total: 0, notStarted: 0, inProgress: 0, done: 0 };
  for (const task of byId.values()) {
    if (childrenById.has(task.id)) continue;
    leafCounts.total += 1;
    if (task.status === TaskStatus.DONE) leafCounts.done += 1;
    else if (task.status === TaskStatus.IN_PROGRESS) leafCounts.inProgress += 1;
    else leafCounts.notStarted += 1;
  }

  const result: TaskProgress[] = [];
  const visited = new Set<string>();
  const visit = (task: ProgressTaskInput): { leafCount: number; doneLeafCount: number } => {
    visited.add(task.id);
    const entry: TaskProgress = {
      taskId: task.id,
      parentId: task.parentId,
      isLeaf: !childrenById.has(task.id),
      leafCount: 0,
      doneLeafCount: 0,
      progressRate: 0,
    };
    result.push(entry);

    if (entry.isLeaf) {
      entry.leafCount = 1;
      entry.doneLeafCount = task.status === TaskStatus.DONE ? 1 : 0;
    } else {
      for (const child of childrenById.get(task.id)!) {
        if (visited.has(child.id)) continue;
        const sub = visit(child);
        entry.leafCount += sub.leafCount;
        entry.doneLeafCount += sub.doneLeafCount;
      }
    }
    entry.progressRate = toProgressRate(entry.doneLeafCount, entry.leafCount);
    return entry;
  };
  for (const root of roots) visit(root);

  return {
    projectProgress: toProgressRate(leafCounts.done, leafCounts.total),
    leafCounts,
    tasks: result,
  };
}
