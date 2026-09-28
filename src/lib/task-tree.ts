import type {
  FeatureProgress,
  FlatTask,
  GeneratedTaskNode,
  Task,
  TaskStatus,
} from "@/lib/domains/task";

/**
 * 백엔드가 각 Task에 parentId만 담아 평탄한 배열로 응답하는 경우를 위한 변환 함수.
 * 응답이 중첩 배열이면 이 단계 없이 그대로 렌더링할 수 있다.
 * 입력 순서를 그대로 유지하며, 부모가 응답에 없는 Task는 루트로 올려 유실시키지 않는다.
 */
export function buildTaskTree(flatTasks: FlatTask[]): Task[] {
  const nodeById = new Map<string, Task>();
  for (const flat of flatTasks) {
    nodeById.set(flat.id, {
      id: flat.id,
      title: flat.title,
      status: flat.status,
      assignee: flat.assignee,
      linkedIssue: flat.linkedIssue,
    });
  }

  const roots: Task[] = [];
  for (const flat of flatTasks) {
    const node = nodeById.get(flat.id)!;
    const parent = flat.parentId ? nodeById.get(flat.parentId) : undefined;

    if (!parent) {
      roots.push(node);
      continue;
    }

    parent.children ??= [];
    parent.children.push(node);
  }

  return roots;
}

/** 하위 Task를 가진 노드의 id 목록. 트리를 모두 펼친 초기 상태를 만들 때 사용한다. */
export function collectParentIds(tasks: Task[]): string[] {
  const ids: string[] = [];
  for (const task of tasks) {
    if (task.children?.length) {
      ids.push(task.id, ...collectParentIds(task.children));
    }
  }
  return ids;
}

/** 최하위(리프) Task만 순회한다. 상위 Task는 하위 작업의 묶음이므로 집계에서 제외한다. */
function forEachLeaf(tasks: Task[], visit: (task: Task) => void) {
  for (const task of tasks) {
    if (task.children?.length) {
      forEachLeaf(task.children, visit);
    } else {
      visit(task);
    }
  }
}

export function countLeafStatuses(tasks: Task[]): Record<TaskStatus, number> {
  const counts: Record<TaskStatus, number> = {
    미시작: 0,
    "진행 중": 0,
    완료: 0,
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
  const total = counts.미시작 + counts["진행 중"] + counts.완료;
  if (total === 0) return 0;
  return Math.round((counts.완료 / total) * 100);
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
    for (const child of task.children ?? []) visit(child);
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
