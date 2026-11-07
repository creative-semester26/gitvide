import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { GithubLink, GithubLinkState, GithubLinkType, Prisma } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { GithubService } from '../github/github.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import {
  CreateTaskGithubLinkDto,
  GithubItemType,
  ITEM_TYPE_TO_LINK_TYPE,
  TaskGithubLinkDto,
  toTaskGithubLinkDto,
} from './dto/task-github-link.dto';

// GithubLink.issuePrNumber는 PostgreSQL integer 컬럼이다
export const MAX_ISSUE_PR_NUMBER = 2_147_483_647;
// 동시에 들어온 등록 요청끼리 직렬화 충돌(P2034)이 나면 다시 시도할 횟수.
// 재시도 때는 먼저 커밋된 매핑이 보이므로 진짜 중복은 409로 끝난다.
const CREATE_LINK_MAX_ATTEMPTS = 3;
// 목록 응답 순서를 고정한다(먼저 등록한 매핑이 앞)
const LINK_ORDER: Prisma.GithubLinkOrderByWithRelationInput[] = [
  { createdAt: 'asc' },
  { id: 'asc' },
];

/** createLinksInTransaction 입력. GitHub에서 존재·상태를 확인한 매핑 한 건 */
export interface VerifiedGithubLinkInput {
  taskId: string;
  issuePrNumber: number;
  type: GithubLinkType;
  state: GithubLinkState;
}

export interface CreateGithubLinkInput {
  projectId: string;
  /** 생략하면 특정 Task에 묶이지 않은 프로젝트 단위 Issue/PR 매핑이 된다. */
  taskId?: string | null;
  issuePrNumber: number;
  type: GithubLinkType;
  state: GithubLinkState;
}

@Injectable()
export class GithubLinkService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectAccess: ProjectAccessService,
    private readonly github: GithubService,
  ) {}

  /**
   * POST /tasks/:taskId/github-links. Task에 연동 저장소의 Issue/PR 한 건을 매핑한다.
   * 1. 입력값 검증 → 2. Task 확인 → 3. 프로젝트 멤버·연동 저장소·GitHub 토큰 확인
   * → 4. 중복 확인 → 5. GitHub에서 실제 존재·소속 저장소 확인 → 6. 중복 재확인 후 저장
   *
   * 같은 Issue/PR은 프로젝트 안에서 Task 하나에만 매핑할 수 있다(Task를 옮기려면 해제 후 재등록).
   * GitHub에서 확인한 상태를 state로 저장하고 lastSyncedAt을 등록 시각으로 채운다.
   */
  async linkTask(taskId: string, body: unknown, userId: string): Promise<TaskGithubLinkDto> {
    const { type, number } = this.parseLinkInput(body);
    const task = await this.findTaskOrThrow(taskId);
    const context = await this.github.getRepositoryContext(task.projectId, userId);

    // GitHub 호출 전에 걸러 API 호출 한도를 아낀다. 동시 요청은 저장 트랜잭션에서 다시 확인한다.
    await this.ensureNotLinked(this.prisma, task.projectId, type, number);
    const state = await this.github.getRepositoryItemState(context, type, number);

    const link = await this.createVerifiedLink({
      projectId: task.projectId,
      taskId: task.id,
      issuePrNumber: number,
      type,
      state,
    });
    return toTaskGithubLinkDto(link);
  }

  /** GET /tasks/:taskId/github-links. Task에 매핑된 Issue/PR 목록(DB 저장값, GitHub 조회 없음). */
  async listTaskLinks(taskId: string, userId: string): Promise<TaskGithubLinkDto[]> {
    const task = await this.findTaskOrThrow(taskId);
    await this.projectAccess.requireMember(task.projectId, userId);
    const links = await this.findLinksByTask(task.projectId, task.id);
    return links.map(toTaskGithubLinkDto);
  }

  /**
   * GET /projects/:projectId/github-links. 프로젝트 전체 매핑 목록(DB 저장값, GitHub 조회 없음).
   * Task가 삭제되어 taskId가 null이 된 프로젝트 단위 매핑도 포함한다.
   */
  async listProjectLinks(projectId: string, userId: string): Promise<TaskGithubLinkDto[]> {
    await this.projectAccess.requireMember(projectId, userId);
    const links = await this.findLinksByProject(projectId);
    return links.map(toTaskGithubLinkDto);
  }

  /**
   * DELETE /projects/:projectId/github-links/:linkId. 매핑만 지우며 GitHub Issue/PR은 건드리지 않는다.
   * 다른 프로젝트의 매핑 id는 없는 것과 같게 LINK_NOT_FOUND로 처리한다.
   */
  async unlink(projectId: string, linkId: string, userId: string): Promise<null> {
    await this.projectAccess.requireMember(projectId, userId);

    // 조회 후 삭제 대신 조건부 삭제 한 번으로 처리해 동시 해제 요청에도 404/200이 정확히 갈린다
    const { count } = await this.prisma.githubLink.deleteMany({ where: { id: linkId, projectId } });
    if (count === 0) {
      throw new NotFoundException({
        errorCode: ErrorCode.LINK_NOT_FOUND,
        message: '해제할 매핑을 찾을 수 없습니다.',
      });
    }

    return null;
  }

  /**
   * Task(또는 프로젝트) ↔ GitHub Issue/PR 매핑을 저장한다.
   * 실제 GitHub 조회/동기화는 이 단계에서 하지 않으므로 lastSyncedAt은 비워 둔다.
   *
   * 중복 매핑(같은 번호를 여러 번 연결)은 스키마에 유니크 제약이 없어 정책이 정해지지 않았으므로
   * 여기서도 막지 않는다.
   */
  async createLink(input: CreateGithubLinkInput): Promise<GithubLink> {
    const { projectId, issuePrNumber, type, state } = input;
    const taskId = input.taskId ?? null;

    // DB 조회 전에 입력값부터 거른다 (잘못된 요청으로 쿼리를 날리지 않기 위해).
    if (!Number.isInteger(issuePrNumber) || issuePrNumber <= 0) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_ERROR,
        message: 'Issue/PR 번호는 양의 정수여야 합니다.',
      });
    }

    // 아직 DTO 검증 계층이 없으므로 Prisma enum 값인지 서비스에서 확인한다.
    if (!Object.values(GithubLinkType).includes(type)) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_ERROR,
        message: '지원하지 않는 GitHub 연결 유형입니다.',
      });
    }

    if (!Object.values(GithubLinkState).includes(state)) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_ERROR,
        message: '지원하지 않는 GitHub 연결 상태입니다.',
      });
    }

    const project = await this.prisma.project.findUnique({ where: { id: projectId } });
    if (!project) {
      throw new NotFoundException({
        errorCode: ErrorCode.PROJECT_NOT_FOUND,
        message: '프로젝트를 찾을 수 없습니다.',
      });
    }

    if (taskId) {
      const task = await this.prisma.task.findUnique({ where: { id: taskId } });
      if (!task) {
        throw new NotFoundException({
          errorCode: ErrorCode.TASK_NOT_FOUND,
          message: 'Task를 찾을 수 없습니다.',
        });
      }

      // 다른 프로젝트의 Task에 Issue/PR이 매핑되면 진행률이 엉뚱한 프로젝트에 반영된다.
      if (task.projectId !== projectId) {
        throw new BadRequestException({
          errorCode: ErrorCode.VALIDATION_ERROR,
          message: '해당 프로젝트에 속한 Task가 아닙니다.',
        });
      }
    }

    return this.prisma.githubLink.create({
      data: { projectId, taskId, issuePrNumber, type, state },
    });
  }

  /**
   * 프로젝트에 저장된 Issue/PR 매핑 목록을 돌려준다. DB에 저장된 값을 그대로 읽을 뿐
   * GitHub 상태를 새로 조회하지 않는다. 매핑이 없으면 빈 배열을 반환한다.
   */
  async findLinksByProject(projectId: string): Promise<GithubLink[]> {
    const project = await this.prisma.project.findUnique({ where: { id: projectId } });
    if (!project) {
      throw new NotFoundException({
        errorCode: ErrorCode.PROJECT_NOT_FOUND,
        message: '프로젝트를 찾을 수 없습니다.',
      });
    }

    return this.prisma.githubLink.findMany({ where: { projectId }, orderBy: LINK_ORDER });
  }

  /**
   * 특정 Task에 연결된 Issue/PR 매핑 목록을 돌려준다. createLink()와 같은 기준으로
   * Project/Task 존재 여부와 소속을 검증한 뒤 DB에 저장된 값만 읽는다.
   */
  async findLinksByTask(projectId: string, taskId: string): Promise<GithubLink[]> {
    const project = await this.prisma.project.findUnique({ where: { id: projectId } });
    if (!project) {
      throw new NotFoundException({
        errorCode: ErrorCode.PROJECT_NOT_FOUND,
        message: '프로젝트를 찾을 수 없습니다.',
      });
    }

    const task = await this.prisma.task.findUnique({ where: { id: taskId } });
    if (!task) {
      throw new NotFoundException({
        errorCode: ErrorCode.TASK_NOT_FOUND,
        message: 'Task를 찾을 수 없습니다.',
      });
    }

    if (task.projectId !== projectId) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_ERROR,
        message: '해당 프로젝트에 속한 Task가 아닙니다.',
      });
    }

    return this.prisma.githubLink.findMany({ where: { projectId, taskId }, orderBy: LINK_ORDER });
  }

  /** 요청 본문을 검증해 DB 값으로 바꾼다. DTO 검증 계층이 없으므로 DB 조회 전에 여기서 거른다. */
  private parseLinkInput(body: unknown): { type: GithubLinkType; number: number } {
    const input = (body ?? {}) as Partial<CreateTaskGithubLinkDto>;
    const itemType = input.itemType as GithubItemType;

    if (!Object.prototype.hasOwnProperty.call(ITEM_TYPE_TO_LINK_TYPE, itemType)) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_ERROR,
        message: "itemType은 'issue' 또는 'pr'이어야 합니다.",
      });
    }

    const number = input.githubItemNumber;
    if (
      typeof number !== 'number' ||
      !Number.isInteger(number) ||
      number <= 0 ||
      number > MAX_ISSUE_PR_NUMBER
    ) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_ERROR,
        message: 'githubItemNumber는 양의 정수여야 합니다.',
      });
    }

    return { type: ITEM_TYPE_TO_LINK_TYPE[itemType], number };
  }

  private async findTaskOrThrow(taskId: string): Promise<{ id: string; projectId: string }> {
    const task = await this.prisma.task.findUnique({
      where: { id: taskId },
      select: { id: true, projectId: true },
    });
    if (!task) {
      throw new NotFoundException({
        errorCode: ErrorCode.TASK_NOT_FOUND,
        message: 'Task를 찾을 수 없습니다.',
      });
    }
    return task;
  }

  /**
   * 여러 Issue/PR을 한 번의 조회로 ensureNotLinked와 같은 기준(같은 프로젝트·유형·번호, Task가 달라도 중복)으로 확인한다.
   * 하나라도 이미 매핑되어 있으면 가장 작은 번호 기준으로 LINK_ALREADY_EXISTS(409)를 던진다.
   * 트랜잭션 밖(GitHub 호출 전 사전 확인)과 안(저장 직전 재확인)에서 모두 쓸 수 있다.
   */
  async ensureNoneLinked(
    client: Prisma.TransactionClient,
    projectId: string,
    type: GithubLinkType,
    issuePrNumbers: number[],
  ): Promise<void> {
    if (issuePrNumbers.length === 0) return;

    const existing = await client.githubLink.findMany({
      where: { projectId, type, issuePrNumber: { in: issuePrNumbers } },
      select: { issuePrNumber: true, taskId: true },
      orderBy: { issuePrNumber: 'asc' },
    });
    if (existing.length === 0) return;

    const [first] = existing;
    throw this.linkAlreadyExists(type, first.issuePrNumber, first.taskId, existing.length);
  }

  /**
   * GitHub에서 존재·상태를 확인한 매핑 여러 건을 호출하는 쪽의 트랜잭션 안에서 저장한다.
   * createVerifiedLink와 같이 GitHub에서 확인한 상태를 state로, 등록 시각을 lastSyncedAt으로 저장한다.
   * 중복 확인은 같은 트랜잭션에서 ensureNoneLinked로 먼저 끝내야 한다(Serializable 격리 수준 권장).
   * 기존 매핑은 수정하거나 지우지 않는다. 저장한 건수를 돌려준다.
   */
  async createLinksInTransaction(
    tx: Prisma.TransactionClient,
    projectId: string,
    links: VerifiedGithubLinkInput[],
    syncedAt: Date,
  ): Promise<number> {
    if (links.length === 0) return 0;

    const { count } = await tx.githubLink.createMany({
      data: links.map((link) => ({
        projectId,
        taskId: link.taskId,
        issuePrNumber: link.issuePrNumber,
        type: link.type,
        state: link.state,
        lastSyncedAt: syncedAt,
      })),
    });
    return count;
  }

  /** 같은 프로젝트에 같은 Issue/PR 매핑이 있으면 409. Task가 달라도 막는다. */
  private async ensureNotLinked(
    client: Prisma.TransactionClient,
    projectId: string,
    type: GithubLinkType,
    issuePrNumber: number,
  ): Promise<void> {
    const existing = await client.githubLink.findFirst({
      where: { projectId, type, issuePrNumber },
      select: { taskId: true },
    });
    if (!existing) return;

    throw this.linkAlreadyExists(type, issuePrNumber, existing.taskId);
  }

  /** 중복 매핑 오류. 단건 등록(ensureNotLinked)과 묶음 저장(ensureNoneLinked)이 같은 문구를 쓴다. */
  private linkAlreadyExists(
    type: GithubLinkType,
    issuePrNumber: number,
    taskId: string | null,
    duplicateCount = 1,
  ): ConflictException {
    const label = `${type === GithubLinkType.ISSUE ? 'Issue' : 'PR'} #${issuePrNumber}`;
    const others = duplicateCount > 1 ? ` (외 ${duplicateCount - 1}건)` : '';
    return new ConflictException({
      errorCode: ErrorCode.LINK_ALREADY_EXISTS,
      message: taskId
        ? `${label}${others}은(는) 이미 Task에 매핑되어 있습니다. 기존 매핑을 해제한 뒤 다시 시도해 주세요.`
        : `${label}${others}은(는) 이미 프로젝트 단위 매핑으로 남아 있습니다. 기존 매핑을 해제한 뒤 다시 시도해 주세요.`,
    });
  }

  /**
   * 중복 확인과 저장을 Serializable 트랜잭션 하나로 묶는다. 스키마에 유니크 제약이 없어
   * 같은 항목을 동시에 등록하는 요청이 둘 다 저장되는 것을 DB 격리 수준으로 막는다.
   */
  private async createVerifiedLink(data: {
    projectId: string;
    taskId: string;
    issuePrNumber: number;
    type: GithubLinkType;
    state: GithubLinkState;
  }): Promise<GithubLink> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.prisma.$transaction(
          async (tx) => {
            await this.ensureNotLinked(tx, data.projectId, data.type, data.issuePrNumber);
            return tx.githubLink.create({ data: { ...data, lastSyncedAt: new Date() } });
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
      } catch (error) {
        const serializationFailure =
          error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034';
        if (!serializationFailure || attempt >= CREATE_LINK_MAX_ATTEMPTS) throw error;
      }
    }
  }
}
