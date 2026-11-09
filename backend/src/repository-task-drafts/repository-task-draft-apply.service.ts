import { ConflictException, Injectable } from '@nestjs/common';
import { GithubLinkState, GithubLinkType, Prisma, Task } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { GithubLinkService, VerifiedGithubLinkInput } from '../github-link/github-link.service';
import { GithubRepositoryContext, GithubService } from '../github/github.service';
import { PrismaService } from '../prisma/prisma.service';
import { InsertedTaskNode, TasksService } from '../tasks/tasks.service';
import { collectIssueNumbers, parseApplyRequest } from './apply-request';
import {
  ApplyRepositoryTaskNodeDto,
  AppliedRepositoryTaskDraftDto,
  AppliedRepositoryTaskNodeDto,
} from './dto/apply-repository-task-draft.dto';

// 동기화(SyncsService)와 같이, Issue마다 GitHub를 한 번씩 부르므로 동시에 보내는 요청 수를 제한한다.
const GITHUB_CONCURRENCY = 5;
// 동시 저장 요청끼리 직렬화 충돌(P2034)이 나면 다시 시도할 횟수(GithubLinkService.createVerifiedLink와 같은 값).
// 재시도 때는 먼저 커밋된 Task가 보이므로 두 번째 요청은 TASK_TREE_NOT_EMPTY로 끝난다.
const APPLY_MAX_ATTEMPTS = 3;
/**
 * Task 최대 80개 + 매핑 최대 80개를 한 건씩 저장하므로 Prisma 기본값(maxWait 2초, timeout 5초)은
 * Render ↔ Supabase 왕복 지연에서 부족할 수 있다. 실제 지연을 측정해 조정한다.
 */
const APPLY_TRANSACTION_OPTIONS = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
  maxWait: 10_000,
  timeout: 20_000,
};

type TaskCountClient = Pick<Prisma.TransactionClient, 'task'>;

/**
 * 저장소 기반 Task Tree 초안 저장 (POST /projects/:projectId/repository-task-drafts/apply, 팀원 B 10주차).
 * 1. 요청 검증(parseApplyRequest) — 잘못된 값은 고치지 않고 400
 * 2. 멤버 권한·연동 저장소·요청자 GitHub 토큰 확인(getRepositoryContext), 초안 저장소와 현재 연결 저장소 대조
 * 3. 사전 확인: 프로젝트에 Task가 없는지, Issue가 이미 매핑되지 않았는지 (GitHub 호출 전에 빨리 실패)
 * 4. Issue마다 GitHub에서 존재·유형(PR 아님)·소속 저장소·상태 확인 (getRepositoryItemState, 트랜잭션 밖)
 * 5. Serializable 트랜잭션: Task 0개·중복 매핑 재확인 → Task 트리 저장(insertTaskTree) → 매핑 저장
 *
 * 기존 Task·GithubLink는 수정하거나 지우지 않는다. 어느 단계에서 실패해도 아무것도 저장되지 않는다.
 */
@Injectable()
export class RepositoryTaskDraftApplyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly github: GithubService,
    private readonly githubLinks: GithubLinkService,
    private readonly tasks: TasksService,
  ) {}

  async apply(projectId: string, body: unknown, userId: string): Promise<AppliedRepositoryTaskDraftDto> {
    const request = parseApplyRequest(body);
    const context = await this.github.getRepositoryContext(projectId, userId);
    this.ensureSameRepository(request.repositoryFullName, context);

    const issueNumbers = collectIssueNumbers(request.tasks);
    await this.ensureNoTasks(this.prisma, projectId);
    await this.githubLinks.ensureNoneLinked(this.prisma, projectId, GithubLinkType.ISSUE, issueNumbers);

    const states = await this.fetchIssueStates(context, issueNumbers);
    const syncedAt = new Date();

    for (let attempt = 1; ; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          await this.ensureNoTasks(tx, projectId);
          await this.githubLinks.ensureNoneLinked(tx, projectId, GithubLinkType.ISSUE, issueNumbers);

          const inserted = await this.tasks.insertTaskTree(tx, projectId, request.tasks);
          const links: VerifiedGithubLinkInput[] = inserted.flatMap(({ node, task }) =>
            node.issueNumbers.map((issuePrNumber) => ({
              taskId: task.id,
              issuePrNumber,
              type: GithubLinkType.ISSUE,
              state: states.get(issuePrNumber)!,
            })),
          );
          const createdLinkCount = await this.githubLinks.createLinksInTransaction(
            tx,
            projectId,
            links,
            syncedAt,
          );

          return toAppliedDto(request.tasks, inserted, createdLinkCount);
        }, APPLY_TRANSACTION_OPTIONS);
      } catch (error) {
        const serializationFailure =
          error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034';
        if (!serializationFailure || attempt >= APPLY_MAX_ATTEMPTS) throw error;
      }
    }
  }

  /** GitHub 저장소 이름은 대소문자를 구분하지 않는다(GithubService와 같은 기준) */
  private ensureSameRepository(requested: string, context: GithubRepositoryContext): void {
    if (requested.toLowerCase() === context.fullName.toLowerCase()) return;

    throw new ConflictException({
      errorCode: ErrorCode.REPOSITORY_MISMATCH,
      message: `초안을 만든 저장소(${requested})와 현재 연결된 저장소(${context.fullName})가 다릅니다. 초안을 다시 만들어 주세요.`,
    });
  }

  /** 첫 버전은 Task가 없는 프로젝트에만 저장한다. 같은 요청을 다시 보내도 두 번째부터는 여기서 막힌다. */
  private async ensureNoTasks(client: TaskCountClient, projectId: string): Promise<void> {
    const count = await client.task.count({ where: { projectId } });
    if (count === 0) return;

    throw new ConflictException({
      errorCode: ErrorCode.TASK_TREE_NOT_EMPTY,
      message: `프로젝트에 이미 Task가 ${count}개 있습니다. 저장소 기반 Task Tree는 Task가 없는 프로젝트에서만 저장할 수 있습니다.`,
    });
  }

  /**
   * Issue마다 매핑 등록(linkTask)과 같은 getRepositoryItemState로 확인한다.
   * 없거나 삭제된 번호, PR 번호, 다른 저장소로 옮겨진 Issue는 404 GITHUB_ITEM_NOT_FOUND로 전체 저장을 멈춘다.
   * 닫힌 Issue는 매핑 등록과 같이 허용하고 CLOSED로 저장한다.
   */
  private async fetchIssueStates(
    context: GithubRepositoryContext,
    issueNumbers: number[],
  ): Promise<Map<number, GithubLinkState>> {
    const states = new Map<number, GithubLinkState>();
    for (let start = 0; start < issueNumbers.length; start += GITHUB_CONCURRENCY) {
      const batch = issueNumbers.slice(start, start + GITHUB_CONCURRENCY);
      const results = await Promise.all(
        batch.map((number) =>
          this.github.getRepositoryItemState(context, GithubLinkType.ISSUE, number),
        ),
      );
      batch.forEach((number, index) => states.set(number, results[index]));
    }
    return states;
  }
}

/** 요청 트리와 같은 모양으로, 노드마다 생성된 Task id를 붙인다 */
const toAppliedDto = (
  nodes: ApplyRepositoryTaskNodeDto[],
  inserted: InsertedTaskNode<ApplyRepositoryTaskNodeDto>[],
  createdLinkCount: number,
): AppliedRepositoryTaskDraftDto => {
  const taskByNode = new Map<ApplyRepositoryTaskNodeDto, Task>(
    inserted.map(({ node, task }) => [node, task]),
  );
  const build = (items: ApplyRepositoryTaskNodeDto[]): AppliedRepositoryTaskNodeDto[] =>
    items.map((node) => {
      const task = taskByNode.get(node)!;
      return {
        id: task.id,
        title: task.title,
        issueNumbers: node.issueNumbers,
        children: build(node.children),
      };
    });

  return {
    createdTaskCount: inserted.length,
    createdLinkCount,
    tasks: build(nodes),
  };
};
