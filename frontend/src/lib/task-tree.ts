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

/** 팀원 A 서버의 최대 트리 깊이(최상위 = 1단계). 넘으면 400 TASK_TREE_TOO_DEEP. */
export const MAX_TASK_TREE_DEPTH = 5;

/** depth단계 Task 밑에 하위 Task를 더 만들 수 있는지. */
export function canAddChild(depth: number): boolean {
  return depth < MAX_TASK_TREE_DEPTH;
}

/** 서브트리 높이. 리프면 1. */
function subtreeHeight(task: Task): number {
  return 1 + Math.max(0, ...task.children.map(subtreeHeight));
}

export type MoveOption = {
  /** 새 상위 Task id. null이면 최상위로 이동. */
  parentId: string | null;
  title: string;
  /** 새 상위 Task의 단계(최상위 선택지는 0). 선택지를 들여 쓸 때 쓴다. */
  depth: number;
  /** 지금 상위 Task인지 */
  current: boolean;
  /** 고를 수 없는 이유. 고를 수 있으면 undefined. */
  disabledReason?: string;
};

/**
 * Task를 옮길 수 있는 상위 Task 선택지(PATCH .../tasks/:taskId { parentId }).
 * statusOptionsFor와 같은 원칙으로 서버가 거부할 선택은 미리 막는다.
 * - 자기 자신·자기 하위 Task 밑(400 TASK_PARENT_INVALID, 순환)은 선택지에서 뺀다.
 * - 옮긴 뒤 서브트리의 가장 깊은 Task가 5단계를 넘는 곳(400 TASK_TREE_TOO_DEEP)은 이유와 함께 막는다.
 * 트리 순서(부모 → 자식)로 나열하며, 맨 앞은 최상위 선택지다.
 */
export function moveOptionsFor(tree: Task[], task: Task): MoveOption[] {
  const height = subtreeHeight(task);
  const options: MoveOption[] = [
    { parentId: null, title: "최상위", depth: 0, current: task.parentId === null },
  ];

  function visit(nodes: Task[], depth: number) {
    for (const node of nodes) {
      // 자기 자신부터는 하위 전체를 건너뛴다.
      if (node.id === task.id) continue;
      const resultDepth = depth + height;
      options.push({
        parentId: node.id,
        title: node.title,
        depth,
        current: node.id === task.parentId,
        disabledReason:
          resultDepth > MAX_TASK_TREE_DEPTH
            ? `옮기면 ${resultDepth}단계가 돼요 (최대 ${MAX_TASK_TREE_DEPTH}단계)`
            : undefined,
      });
      visit(node.children, depth + 1);
    }
  }
  visit(tree, 1);
  return options;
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

/** GET /api/projects/{id}/progress 응답 중 Dashboard가 쓰는 부분. */
export type ServerProgress = {
  projectProgress: number;
  leafCounts: { notStarted: number; inProgress: number; done: number };
  tasks: TaskProgressRate[];
};

/**
 * Dashboard의 세 지표(전체 진행률·상태별 개수·기능별 진행도)를 만든다.
 * 서버 진행률이 있으면 세 값을 모두 그 응답에서 가져와 같은 계산 결과로 맞추고,
 * 없으면(조회 실패) 같은 규칙으로 트리에서 산출한다. 기능 목록과 이름은 트리의 최상위 Task에서 온다.
 */
export function summarizeProgress(tasks: Task[], server: ServerProgress | null) {
  const features = calcFeatureProgress(tasks);
  if (!server) {
    return {
      projectProgress: calcProgress(tasks),
      statusCounts: countLeafStatuses(tasks),
      featureProgress: features,
    };
  }
  const rateById = new Map(server.tasks.map((t) => [t.taskId, t.progressRate]));
  return {
    projectProgress: server.projectProgress,
    statusCounts: {
      NOT_STARTED: server.leafCounts.notStarted,
      IN_PROGRESS: server.leafCounts.inProgress,
      DONE: server.leafCounts.done,
    } satisfies Record<TaskStatus, number>,
    // 트리와 진행률 조회 사이에 Task가 추가되면 서버 값이 없을 수 있어 트리 값으로 둔다.
    featureProgress: features.map((f) => ({
      ...f,
      percentage: rateById.get(f.id) ?? f.percentage,
    })),
  };
}

/** 진행률 근거의 리프 Task 한 건. path는 기능(최상위 Task) 아래 상위 Task 제목들이다. */
export type ProgressBasisLeaf = {
  id: string;
  title: string;
  status: TaskStatus;
  path: string[];
};

/** 기능(최상위 Task) 하나의 진행률 근거: 완료 리프 수 / 전체 리프 수와 그 리프 목록. */
export type ProgressBasisFeature = {
  id: string;
  title: string;
  done: number;
  total: number;
  leaves: ProgressBasisLeaf[];
};

/**
 * 진행률 근거 보기(9회차 C)용. 진행률 계산(calcProgress, 서버 progress.calculator)과 같이 리프만,
 * 완료는 DONE만 센다. 하위가 없는 최상위 Task는 자기 자신이 리프 하나인 기능이다.
 */
export function collectProgressBasis(tasks: Task[]): ProgressBasisFeature[] {
  return tasks.map((feature) => {
    const leaves: ProgressBasisLeaf[] = [];
    const visit = (task: Task, path: string[]) => {
      if (task.children.length === 0) {
        leaves.push({ id: task.id, title: task.title, status: task.status, path });
        return;
      }
      for (const child of task.children) {
        visit(child, task === feature ? path : [...path, task.title]);
      }
    };
    visit(feature, []);
    return {
      id: feature.id,
      title: feature.title,
      done: leaves.filter((leaf) => leaf.status === "DONE").length,
      total: leaves.length,
      leaves,
    };
  });
}

/** AI가 생성한 트리의 전체 노드 수(상위·하위 모두). "Task N개를 만들었어요" 안내에 쓴다. */
export function countTaskNodes(nodes: GeneratedTaskNode[]): number {
  return nodes.reduce((sum, node) => sum + 1 + countTaskNodes(node.children), 0);
}
