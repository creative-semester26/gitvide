import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Task, TaskStatus } from '@prisma/client';
import { TaskNode } from '../ai/ai.service';
import { ErrorCode } from '../common/constants/error-code';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { CreateTaskDto, UpdateTaskDto, UpdateTaskStatusDto } from './dto/task.dto';

/**
 * AI가 반환하는 Task Tree는 이론상 무한히 깊어질 수 있다.
 * DB에 재귀 삽입하기 전 방어적으로 깊이를 제한한다 (4주차 기준 합리적인 값).
 * 5주차부터는 사용자가 직접 Task를 추가하거나 옮길 때도 같은 한도를 적용한다.
 */
const MAX_TASK_TREE_DEPTH = 5;

const TASK_TITLE_MAX_LENGTH = 200;

/**
 * 허용하는 상태 전이. 완료된 Task를 다시 열 때는 IN_PROGRESS로만 되돌린다
 * (DONE → NOT_STARTED로 바로 가면 "한 번도 손대지 않은 일"처럼 보여 진행 이력이 왜곡된다).
 */
const ALLOWED_STATUS_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  [TaskStatus.NOT_STARTED]: [TaskStatus.IN_PROGRESS, TaskStatus.DONE],
  [TaskStatus.IN_PROGRESS]: [TaskStatus.NOT_STARTED, TaskStatus.DONE],
  [TaskStatus.DONE]: [TaskStatus.IN_PROGRESS],
};

const TASK_FIELDS = {
  id: true,
  projectId: true,
  parentId: true,
  title: true,
  status: true,
  progressRate: true,
  createdAt: true,
  updatedAt: true,
  assignee: {
    select: {
      id: true,
      githubLogin: true,
      name: true,
      profileUrl: true,
    },
  },
} satisfies Prisma.TaskSelect;

export type TaskView = Prisma.TaskGetPayload<{ select: typeof TASK_FIELDS }>;
export type TaskTreeNode = TaskView & { children: TaskTreeNode[] };

/** 트랜잭션 안팎에서 같은 조회 로직을 쓰기 위한 최소 타입. */
type TaskClient = Pick<Prisma.TransactionClient, 'task'>;

/** insertTaskTree가 받는 트리 노드. AI 생성 노드(TaskNode)나 저장소 초안 노드처럼 필드가 더 있어도 된다. */
export interface TaskTreeInputNode<T> {
  title: string;
  children: T[];
}

/** insertTaskTree 결과: 입력 노드와 그 노드로 생성된 Task */
export interface InsertedTaskNode<T> {
  node: T;
  task: Task;
}

export interface TaskStatusChange {
  id: string;
  status: TaskStatus;
}

export interface TaskStatusUpdateResult {
  task: TaskView;
  /** 상태 변경에 따라 자동으로 바뀐 상위 Task들 (가까운 부모부터). 프론트가 트리를 다시 그릴 때 사용한다. */
  changedAncestors: TaskStatusChange[];
}

/**
 * 생성·수정 응답. 기존 응답(Task 한 건)을 깨지 않도록 Task 필드 옆에 changedAncestors만 덧붙인다.
 * 완료된 상위 밑에 추가하거나 옮기면 서버가 상위를 다시 여는데, 프론트가 트리를 다시 조회하지 않고 반영하도록 한다.
 */
export type TaskWithChangedAncestors = TaskView & { changedAncestors: TaskStatusChange[] };

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectAccess: ProjectAccessService,
  ) {}

  /**
   * AI가 생성한 Task Tree를 프로젝트의 실제 Task row로 저장한다.
   * 최상위 노드는 parentId = null, 자식 노드는 방금 생성된 부모의 id를 parentId로 갖는다.
   * status/progressRate/assigneeId는 Prisma 기본값을 그대로 쓰고 AI가 지정하지 않는다.
   *
   * 트리 전체를 하나의 트랜잭션으로 묶어서, 중간에 실패하면 일부 Task만 남지 않도록 한다.
   */
  async createTaskTree(projectId: string, tasks: TaskNode[]): Promise<Task[]> {
    return this.prisma.$transaction(async (tx) => {
      const inserted = await this.insertTaskTree(tx, projectId, tasks);
      return inserted.map(({ task }) => task);
    });
  }

  /**
   * createTaskTree의 저장 로직을 호출하는 쪽의 트랜잭션 안에서 실행한다.
   * 저장 규칙은 createTaskTree와 같다: 최상위는 parentId = null, 자식은 방금 생성된 부모의 id,
   * status/progressRate/assigneeId는 Prisma 기본값, MAX_TASK_TREE_DEPTH 초과 시 TASK_TREE_TOO_DEEP.
   * 제목 검증과 권한 확인은 하지 않는다(호출하는 쪽 책임).
   *
   * 입력 노드와 생성된 Task를 생성 순서(부모 → 자식, 형제는 입력 순서)대로 짝지어 돌려준다.
   * 저장소 초안 저장처럼 노드에 딸린 정보(Issue 번호 등)를 생성된 Task id에 연결할 때 쓴다.
   */
  async insertTaskTree<T extends TaskTreeInputNode<T>>(
    tx: TaskClient,
    projectId: string,
    nodes: T[],
  ): Promise<InsertedTaskNode<T>[]> {
    const inserted: InsertedTaskNode<T>[] = [];

    const insertNode = async (node: T, parentId: string | null, depth: number) => {
      if (depth > MAX_TASK_TREE_DEPTH) {
        throw this.treeTooDeep();
      }

      const task = await tx.task.create({
        data: {
          projectId,
          parentId,
          title: node.title,
        },
      });
      inserted.push({ node, task });

      for (const child of node.children) {
        await insertNode(child, task.id, depth + 1);
      }
    };

    for (const node of nodes) {
      await insertNode(node, null, 1);
    }

    return inserted;
  }

  /** 프로젝트의 전체 Task를 트리 형태로 돌려준다. 같은 부모 아래에서는 생성 순서대로 정렬한다. */
  async findTree(projectId: string, userId: string): Promise<TaskTreeNode[]> {
    await this.projectAccess.requireMember(projectId, userId);

    const tasks = await this.prisma.task.findMany({
      where: { projectId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: TASK_FIELDS,
    });

    const nodes = new Map<string, TaskTreeNode>(
      tasks.map((task) => [task.id, { ...task, children: [] }]),
    );
    const roots: TaskTreeNode[] = [];
    for (const node of nodes.values()) {
      const parent = node.parentId ? nodes.get(node.parentId) : undefined;
      // 부모를 찾지 못하는 row는 고아로 숨기지 않고 최상위로 올려서 보여 준다.
      if (parent) parent.children.push(node);
      else roots.push(node);
    }
    return roots;
  }

  async findOne(projectId: string, taskId: string, userId: string): Promise<TaskView> {
    await this.projectAccess.requireMember(projectId, userId);
    return this.findTaskOrThrow(projectId, taskId);
  }

  async create(
    projectId: string,
    input: CreateTaskDto,
    userId: string,
  ): Promise<TaskWithChangedAncestors> {
    await this.projectAccess.requireMember(projectId, userId);
    const title = this.requireTitle(input?.title);
    const parentId = input?.parentId ?? null;
    const assigneeId = await this.validateAssignee(projectId, input?.assigneeId);

    if (parentId) {
      await this.findParentOrThrow(projectId, parentId);
      const parentDepth = await this.getDepth(this.prisma, parentId);
      if (parentDepth + 1 > MAX_TASK_TREE_DEPTH) throw this.treeTooDeep();
    }

    return this.prisma.$transaction(async (tx) => {
      const task = await tx.task.create({
        data: { projectId, parentId, assigneeId, title },
        select: TASK_FIELDS,
      });
      // 완료된 Task 밑에 새 일이 생기면 그 상위 Task들은 더 이상 완료 상태가 아니다.
      const changedAncestors = await this.syncAncestorStatuses(tx, parentId, task.status);
      return { ...task, changedAncestors };
    });
  }

  async update(
    projectId: string,
    taskId: string,
    input: UpdateTaskDto,
    userId: string,
  ): Promise<TaskWithChangedAncestors> {
    await this.projectAccess.requireMember(projectId, userId);
    if (!input || typeof input !== 'object') {
      throw this.validationError('수정할 Task 정보를 입력해 주세요.');
    }
    if ('status' in input) {
      throw this.validationError(
        '상태는 PATCH /projects/:projectId/tasks/:taskId/status로 변경해 주세요.',
      );
    }
    const current = await this.findTaskOrThrow(projectId, taskId);

    const data: Prisma.TaskUncheckedUpdateInput = {};
    if ('title' in input) data.title = this.requireTitle(input.title);
    if ('assigneeId' in input) {
      data.assigneeId = await this.validateAssignee(projectId, input.assigneeId);
    }
    if ('parentId' in input) {
      data.parentId = await this.validateNewParent(projectId, taskId, input.parentId ?? null);
    }

    if (Object.keys(data).length === 0) {
      throw this.validationError('수정할 Task 정보를 입력해 주세요.');
    }

    return this.prisma.$transaction(async (tx) => {
      const task = await tx.task.update({
        where: { id: taskId },
        data,
        select: TASK_FIELDS,
      });
      const changedAncestors =
        task.parentId && task.parentId !== current.parentId
          ? await this.syncAncestorStatuses(tx, task.parentId, task.status)
          : [];
      return { ...task, changedAncestors };
    });
  }

  /**
   * Task 상태를 바꾼다.
   * - ALLOWED_STATUS_TRANSITIONS에 없는 전이는 거부한다.
   * - 하위 Task가 모두 DONE이어야 DONE으로 바꿀 수 있다.
   * - 변경 결과를 상위 Task에 반영한다 (syncAncestorStatuses 참고).
   * 같은 상태로 바꾸는 요청은 아무것도 바꾸지 않고 현재 값을 돌려준다 (재시도에 안전하도록).
   */
  async updateStatus(
    projectId: string,
    taskId: string,
    input: UpdateTaskStatusDto,
    userId: string,
  ): Promise<TaskStatusUpdateResult> {
    await this.projectAccess.requireMember(projectId, userId);
    const status = input?.status;
    if (!Object.values(TaskStatus).includes(status)) {
      throw this.validationError('상태는 NOT_STARTED, IN_PROGRESS, DONE 중 하나여야 합니다.');
    }

    const current = await this.findTaskOrThrow(projectId, taskId);
    if (current.status === status) return { task: current, changedAncestors: [] };

    if (!ALLOWED_STATUS_TRANSITIONS[current.status].includes(status)) {
      throw new BadRequestException({
        errorCode: ErrorCode.TASK_INVALID_STATUS_TRANSITION,
        message: `${current.status}에서 ${status}(으)로 상태를 바꿀 수 없습니다.`,
      });
    }

    if (status === TaskStatus.DONE) {
      const unfinishedChildren = await this.prisma.task.count({
        where: { parentId: taskId, status: { not: TaskStatus.DONE } },
      });
      if (unfinishedChildren > 0) {
        throw new ConflictException({
          errorCode: ErrorCode.TASK_CHILDREN_NOT_DONE,
          message: `완료되지 않은 하위 Task가 ${unfinishedChildren}개 있습니다.`,
        });
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const task = await tx.task.update({
        where: { id: taskId },
        data: { status },
        select: TASK_FIELDS,
      });
      const changedAncestors = await this.syncAncestorStatuses(tx, task.parentId, status);
      return { task, changedAncestors };
    });
  }

  /**
   * GitHub 동기화에서 연결된 Issue/PR이 모두 끝난 Task를 DONE으로 올린다. 호출하는 쪽의 트랜잭션 안에서 실행한다.
   * - 이미 DONE이거나, 완료되지 않은 하위 Task가 있으면 건너뛴다 (상태 변경 API의 TASK_CHILDREN_NOT_DONE 규칙과 같다).
   * - 깊은 Task부터 처리해서, 하위와 상위가 함께 대상이면 하위가 먼저 끝나 상위도 완료될 수 있게 한다.
   * - 상위 Task 반영은 상태 변경 API와 같은 syncAncestorStatuses를 쓴다.
   * 실제로 DONE이 된 Task id 목록을 돌려준다.
   */
  async completeTasksFromGithub(
    tx: TaskClient,
    projectId: string,
    taskIds: string[],
  ): Promise<string[]> {
    if (taskIds.length === 0) return [];

    // 대상마다 부모를 따라 올라가며 조회하면 (대상 수 × 깊이)번 쿼리가 나간다(10회차 성능 점검).
    // 프로젝트 Task의 부모 관계를 한 번에 읽어 메모리에서 깊이를 구한다.
    const parentById = new Map(
      (
        await tx.task.findMany({ where: { projectId }, select: { id: true, parentId: true } })
      ).map((task) => [task.id, task.parentId] as const),
    );
    const depthOf = (id: string): number => {
      let depth = 0;
      let currentId: string | null | undefined = id;
      // 데이터가 순환 상태로 깨져 있어도 끝나도록 getDepth와 같은 한도에서 멈춘다
      while (currentId && depth <= MAX_TASK_TREE_DEPTH) {
        depth += 1;
        currentId = parentById.get(currentId);
      }
      return depth;
    };
    const depths = new Map(taskIds.map((id) => [id, depthOf(id)] as const));
    const ordered = [...taskIds].sort((a, b) => depths.get(b)! - depths.get(a)!);

    const completed: string[] = [];
    for (const taskId of ordered) {
      const task = await tx.task.findFirst({
        where: { id: taskId, projectId },
        select: { id: true, parentId: true, status: true },
      });
      if (!task || task.status === TaskStatus.DONE) continue;

      const unfinishedChildren = await tx.task.count({
        where: { parentId: taskId, status: { not: TaskStatus.DONE } },
      });
      if (unfinishedChildren > 0) continue;

      await tx.task.update({ where: { id: taskId }, data: { status: TaskStatus.DONE } });
      await this.syncAncestorStatuses(tx, task.parentId, TaskStatus.DONE);
      completed.push(taskId);
    }
    return completed;
  }

  /**
   * Task와 모든 하위 Task를 함께 삭제한다. 연결돼 있던 Issue/PR 매핑은 지우지 않고
   * taskId만 비워서 프로젝트 단위 매핑으로 남긴다 (GitHub 쪽 데이터는 팀원 B 영역이므로 보존).
   */
  async remove(
    projectId: string,
    taskId: string,
    userId: string,
  ): Promise<{ id: string; deletedCount: number }> {
    await this.projectAccess.requireAdmin(projectId, userId);
    await this.findTaskOrThrow(projectId, taskId);

    const deletedCount = await this.prisma.$transaction(async (tx) => {
      const { ids } = await this.collectSubtree(tx, taskId);
      await tx.githubLink.updateMany({
        where: { taskId: { in: ids } },
        data: { taskId: null },
      });
      // 자기참조 FK는 문장 단위로 검사되므로 부모·자식을 한 번의 DELETE로 지우면 순서 문제가 없다.
      const { count } = await tx.task.deleteMany({ where: { id: { in: ids } } });
      return count;
    });

    return { id: taskId, deletedCount };
  }

  /**
   * 하위 Task의 상태가 정해진 뒤 부모 쪽으로 올라가며 상태를 맞춘다.
   * - 하위에 시작된 일이 생기면 NOT_STARTED 부모는 IN_PROGRESS가 된다.
   * - 하위에 완료되지 않은 일이 생기면 DONE 부모는 IN_PROGRESS로 다시 열린다.
   * 하위가 모두 끝나도 부모를 자동으로 DONE 처리하지는 않는다. 완료 판단은 사람이 하고,
   * Issue/PR 기반 진행률(progressRate)은 팀원 B의 계산 로직이 따로 반영한다.
   */
  private async syncAncestorStatuses(
    tx: TaskClient,
    parentId: string | null,
    childStatus: TaskStatus,
  ): Promise<TaskStatusChange[]> {
    const changed: TaskStatusChange[] = [];
    let currentId = parentId;
    let status = childStatus;

    while (currentId && changed.length < MAX_TASK_TREE_DEPTH) {
      const parent: { id: string; parentId: string | null; status: TaskStatus } | null =
        await tx.task.findUnique({
          where: { id: currentId },
          select: { id: true, parentId: true, status: true },
        });
      if (!parent) break;

      const shouldStart =
        parent.status === TaskStatus.NOT_STARTED && status !== TaskStatus.NOT_STARTED;
      const shouldReopen = parent.status === TaskStatus.DONE && status !== TaskStatus.DONE;
      if (!shouldStart && !shouldReopen) break;

      await tx.task.update({ where: { id: parent.id }, data: { status: TaskStatus.IN_PROGRESS } });
      changed.push({ id: parent.id, status: TaskStatus.IN_PROGRESS });
      currentId = parent.parentId;
      status = TaskStatus.IN_PROGRESS;
    }

    return changed;
  }

  /**
   * 상위 Task를 바꿀 때 검증한다. 자기 자신이나 자신의 하위 Task 밑으로 옮기면 순환이 생기고,
   * 옮긴 뒤 서브트리의 가장 깊은 노드가 최대 깊이를 넘으면 안 된다.
   */
  private async validateNewParent(
    projectId: string,
    taskId: string,
    parentId: string | null,
  ): Promise<string | null> {
    if (parentId === null) return null;
    if (parentId === taskId) {
      throw this.parentInvalid('Task를 자기 자신의 하위로 옮길 수 없습니다.');
    }

    await this.findParentOrThrow(projectId, parentId);
    const subtree = await this.collectSubtree(this.prisma, taskId);
    if (subtree.ids.includes(parentId)) {
      throw this.parentInvalid('Task를 자신의 하위 Task 밑으로 옮길 수 없습니다.');
    }

    const parentDepth = await this.getDepth(this.prisma, parentId);
    if (parentDepth + subtree.height > MAX_TASK_TREE_DEPTH) throw this.treeTooDeep();
    return parentId;
  }

  /** 담당자는 프로젝트 소유자이거나 멤버여야 한다. */
  private async validateAssignee(
    projectId: string,
    assigneeId: string | null | undefined,
  ): Promise<string | null> {
    if (assigneeId === undefined || assigneeId === null) return null;
    if (typeof assigneeId !== 'string' || !assigneeId) {
      throw this.validationError('담당자 id 형식이 올바르지 않습니다.');
    }

    const count = await this.prisma.project.count({
      where: {
        id: projectId,
        OR: [{ ownerId: assigneeId }, { members: { some: { userId: assigneeId } } }],
      },
    });
    if (count === 0) {
      throw new BadRequestException({
        errorCode: ErrorCode.TASK_ASSIGNEE_NOT_MEMBER,
        message: '담당자는 프로젝트 멤버여야 합니다.',
      });
    }
    return assigneeId;
  }

  /** 최상위 Task의 깊이를 1로 보고 부모를 따라 올라가며 센다. */
  private async getDepth(client: TaskClient, taskId: string): Promise<number> {
    let depth = 0;
    let currentId: string | null = taskId;
    while (currentId) {
      depth += 1;
      // 데이터가 이미 순환 상태로 깨져 있어도 무한 루프에 빠지지 않도록 끊는다.
      if (depth > MAX_TASK_TREE_DEPTH + 1) break;
      const current: { parentId: string | null } | null = await client.task.findUnique({
        where: { id: currentId },
        select: { parentId: true },
      });
      currentId = current?.parentId ?? null;
    }
    return depth;
  }

  /** 루트를 포함한 서브트리의 id 목록과 높이(루트만 있으면 1)를 단계별 조회로 구한다. */
  private async collectSubtree(
    client: TaskClient,
    rootId: string,
  ): Promise<{ ids: string[]; height: number }> {
    const ids = [rootId];
    let frontier = [rootId];
    let height = 1;

    while (frontier.length > 0) {
      const children = await client.task.findMany({
        where: { parentId: { in: frontier } },
        select: { id: true },
      });
      frontier = children.map((child) => child.id).filter((id) => !ids.includes(id));
      if (frontier.length === 0) break;
      ids.push(...frontier);
      height += 1;
    }

    return { ids, height };
  }

  private async findTaskOrThrow(projectId: string, taskId: string): Promise<TaskView> {
    // projectId까지 조건에 넣어서 다른 프로젝트의 Task id로 접근하는 경우도 404로 처리한다.
    const task = await this.prisma.task.findFirst({
      where: { id: taskId, projectId },
      select: TASK_FIELDS,
    });
    if (!task) {
      throw new NotFoundException({
        errorCode: ErrorCode.TASK_NOT_FOUND,
        message: 'Task를 찾을 수 없습니다.',
      });
    }
    return task;
  }

  private async findParentOrThrow(projectId: string, parentId: string) {
    if (typeof parentId !== 'string' || !parentId) {
      throw this.parentInvalid('상위 Task id 형식이 올바르지 않습니다.');
    }
    const parent = await this.prisma.task.findFirst({
      where: { id: parentId, projectId },
      select: { id: true, status: true },
    });
    if (!parent) {
      throw this.parentInvalid('상위 Task를 찾을 수 없거나 다른 프로젝트의 Task입니다.');
    }
    return parent;
  }

  private requireTitle(value: unknown): string {
    if (typeof value !== 'string' || !value.trim()) {
      throw this.validationError('Task 제목을 입력해 주세요.');
    }
    const trimmed = value.trim();
    if (trimmed.length > TASK_TITLE_MAX_LENGTH) {
      throw this.validationError(`Task 제목은 ${TASK_TITLE_MAX_LENGTH}자 이하여야 합니다.`);
    }
    return trimmed;
  }

  private treeTooDeep(): BadRequestException {
    return new BadRequestException({
      errorCode: ErrorCode.TASK_TREE_TOO_DEEP,
      message: `Task Tree 깊이가 최대 ${MAX_TASK_TREE_DEPTH}단계를 초과했습니다.`,
    });
  }

  private parentInvalid(message: string): BadRequestException {
    return new BadRequestException({ errorCode: ErrorCode.TASK_PARENT_INVALID, message });
  }

  private validationError(message: string): BadRequestException {
    return new BadRequestException({ errorCode: ErrorCode.VALIDATION_ERROR, message });
  }
}
