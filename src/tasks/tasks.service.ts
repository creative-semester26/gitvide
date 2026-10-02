import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Task } from '@prisma/client';
import { TaskNode } from '../ai/ai.service';
import { ErrorCode } from '../common/constants/error-code';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { CreateTaskDto, UpdateTaskDto } from './dto/task.dto';

/**
 * AI가 반환하는 Task Tree는 이론상 무한히 깊어질 수 있다.
 * DB에 재귀 삽입하기 전 방어적으로 깊이를 제한한다 (4주차 기준 합리적인 값).
 * 5주차부터는 사용자가 직접 Task를 추가하거나 옮길 때도 같은 한도를 적용한다.
 */
const MAX_TASK_TREE_DEPTH = 5;

const TASK_TITLE_MAX_LENGTH = 200;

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
      const created: Task[] = [];

      const insertNode = async (node: TaskNode, parentId: string | null, depth: number) => {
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
        created.push(task);

        for (const child of node.children) {
          await insertNode(child, task.id, depth + 1);
        }
      };

      for (const node of tasks) {
        await insertNode(node, null, 1);
      }

      return created;
    });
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

  async create(projectId: string, input: CreateTaskDto, userId: string): Promise<TaskView> {
    await this.projectAccess.requireMember(projectId, userId);
    const title = this.requireTitle(input?.title);
    const parentId = input?.parentId ?? null;
    const assigneeId = await this.validateAssignee(projectId, input?.assigneeId);

    if (parentId) {
      await this.findParentOrThrow(projectId, parentId);
      const parentDepth = await this.getDepth(this.prisma, parentId);
      if (parentDepth + 1 > MAX_TASK_TREE_DEPTH) throw this.treeTooDeep();
    }

    return this.prisma.task.create({
      data: { projectId, parentId, assigneeId, title },
      select: TASK_FIELDS,
    });
  }

  async update(
    projectId: string,
    taskId: string,
    input: UpdateTaskDto,
    userId: string,
  ): Promise<TaskView> {
    await this.projectAccess.requireMember(projectId, userId);
    if (!input || typeof input !== 'object') {
      throw this.validationError('수정할 Task 정보를 입력해 주세요.');
    }
    await this.findTaskOrThrow(projectId, taskId);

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

    return this.prisma.task.update({
      where: { id: taskId },
      data,
      select: TASK_FIELDS,
    });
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
