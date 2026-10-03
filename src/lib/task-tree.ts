import {
  ALLOWED_STATUS_TRANSITIONS,
  type FeatureProgress,
  type FlatTask,
  type GeneratedTaskNode,
  type Task,
  type TaskStatus,
  type TaskStatusChange,
} from "@/lib/domains/task";

/**
 * parentId만 가진 평탄한 Task 배열을 중첩 트리로 바꾼다. 실제 서버는 이미 트리로 응답하므로
 * 목 DB가 서버와 같은 응답을 만들 때와, 화면이 평탄 상태를 다시 트리로 그릴 때 쓴다.
 * 서버 응답과 같이 리프에도 빈 children을 두고, 입력 순서를 그대로 유지하며,
 * 부모가 배열에 없는 Task는 루트로 올려 유실시키지 않는다(서버 findTree와 같은 규칙).
 */
export function buildTaskTree(flatTasks: FlatTask[]): Task[] {
  const nodeById = new Map<string, Task>();
  for (const flat of flatTasks) {
    nodeById.set(flat.id, { ...flat, children: [] });
  }

  const roots: Task[] = [];
  for (const flat of flatTasks) {
    const node = nodeById.get(flat.id)!;
    const parent = flat.parentId ? nodeById.get(flat.parentId) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }

  return roots;
}

/**
 * 트리 응답을 평탄 배열로 편다(부모 → 자식 순서). 화면은 이 형태로 상태를 들고 있어야
 * 수정·상태 변경 응답을 id 하나로 바로 반영할 수 있다.
 */
export function flattenTaskTree(tree: Task[]): FlatTask[] {
  const flat: FlatTask[] = [];
  function visit(node: Task) {
    // children은 평탄 상태에 남기지 않는다(트리는 그릴 때마다 parentId로 다시 만든다).
    const { children, ...task } = node;
    flat.push(task);
    children.forEach(visit);
  }
  tree.forEach(visit);
  return flat;
}

/** 상태 변경 응답의 changedAncestors를 평탄 배열에 반영한다. 원본 배열은 바꾸지 않는다. */
export function applyStatusChanges(
  tasks: FlatTask[],
  changes: TaskStatusChange[]
): FlatTask[] {
  if (changes.length === 0) return tasks;
  const statusById = new Map(changes.map((change) => [change.id, change.status]));
  return tasks.map((task) =>
    statusById.has(task.id) ? { ...task, status: statusById.get(task.id)! } : task
  );
}

export type StatusOption = {
  status: TaskStatus;
  /** 선택할 수 없는 이유. 선택 가능하면 undefined. */
  disabledReason?: string;
};

/**
 * 상태 선택지에 무엇을 보여줄지 정한다. 서버 전이 표에 없는 상태는 아예 빼고,
 * 하위 Task가 남아 있어 DONE이 거부될 상황(409 TASK_CHILDREN_NOT_DONE)은 이유와 함께 막는다.
 * 하위 Task가 DONE이면 그 아래도 모두 DONE이므로 바로 아래 자식만 보면 된다.
 */
export function statusOptionsFor(task: Task): StatusOption[] {
  const unfinishedChildren = task.children.filter((child) => child.status !== "DONE");
  return ALLOWED_STATUS_TRANSITIONS[task.status].map((status) =>
    status === "DONE" && unfinishedChildren.length > 0
      ? {
          status,
          disabledReason: `완료되지 않은 하위 Task ${unfinishedChildren.length}개`,
        }
      : { status }
  );
}

/** 하위 Task를 가진 노드의 id 목록. 트리를 모두 펼친 초기 상태를 만들 때 사용한다. */
export function collectParentIds(tasks: Task[]): string[] {
  const ids: string[] = [];
  for (const task of tasks) {
    if (task.children.length) {
      ids.push(task.id, ...collectParentIds(task.children));
    }
  }
  return ids;
}

/** 최하위(리프) Task만 순회한다. 상위 Task는 하위 작업의 묶음이므로 집계에서 제외한다. */
function forEachLeaf(tasks: Task[], visit: (task: Task) => void) {
  for (const task of tasks) {
    if (task.children.length) {
      forEachLeaf(task.children, visit);
    } else {
      visit(task);
    }
  }
}

export function countLeafStatuses(tasks: Task[]): Record<TaskStatus, number> {
  const counts: Record<TaskStatus, number> = {
    NOT_STARTED: 0,
    IN_PROGRESS: 0,
    DONE: 0,
  };
  forEachLeaf(tasks, (task) => {
    counts[task.status] += 1;
  });
  return counts;
}

/**
 * 진행률(%) = 완료된 리프 Task 수 / 전체 리프 Task 수.
 * 실제 서비스에서는 팀원 B의 진행률 계산 API 값을 사용하며,
 * 현재는 API 연동 전까지 화면 검증을 위해 동일 규칙을 프론트에서 임시 산출한다.
 */
export function calcProgress(tasks: Task[]): number {
  const counts = countLeafStatuses(tasks);
  const total = counts.NOT_STARTED + counts.IN_PROGRESS + counts.DONE;
  if (total === 0) return 0;
  return Math.round((counts.DONE / total) * 100);
}

/** GET /api/projects/{id}/progress 응답의 tasks 배열 한 건. */
export type TaskProgressRate = { taskId: string; progressRate: number };

/**
 * Task별 진행률(0~100)을 트리 전체에 대해 산출한다.
 * 리프는 완료 여부(0 또는 100), 상위 Task는 하위 리프들의 평균이다.
 * 서버(팀원 B)가 Issue/PR 상태로 계산한 progressRate를 내려주면 이 함수는 필요 없어지며,
 * 연동 전까지 같은 응답 형태를 목업으로 만들기 위해 사용한다.
 */
export function calcTaskProgressRates(tasks: Task[]): TaskProgressRate[] {
  const rates: TaskProgressRate[] = [];

  function visit(task: Task) {
    rates.push({ taskId: task.id, progressRate: calcProgress([task]) });
    for (const child of task.children) visit(child);
  }

  for (const task of tasks) visit(task);
  return rates;
}

/** 최상위 Task 한 건을 하나의 '기능'으로 보고 기능별 진행도를 산출한다. */
export function calcFeatureProgress(tasks: Task[]): FeatureProgress[] {
  return tasks.map((task) => ({
    id: task.id,
    label: task.title,
    percentage: calcProgress([task]),
  }));
}

/** AI가 생성한 트리의 전체 노드 수(상위·하위 모두). "Task N개를 만들었어요" 안내에 쓴다. */
export function countTaskNodes(nodes: GeneratedTaskNode[]): number {
  return nodes.reduce((sum, node) => sum + 1 + countTaskNodes(node.children), 0);
}
