import { ConflictException, HttpException, Injectable } from '@nestjs/common';
import { GithubLink, GithubLinkState, GithubLinkType, Prisma } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { GithubPullResponse, toGithubPullDto } from '../github/dto/github-pull.dto';
import { GithubRepositoryContext, GithubService } from '../github/github.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProgressSnapshotsService } from '../snapshots/progress-snapshots.service';
import { TasksService } from '../tasks/tasks.service';
import { SyncResultDto } from './dto/sync-result.dto';
import { extractTaskReferences } from './task-reference';

// 매핑마다 GitHub를 한 번씩 부르므로, 한꺼번에 몰리지 않게 동시에 보내는 요청 수를 제한한다.
const GITHUB_CONCURRENCY = 5;
// 매핑 자동 인식은 최근 수정된 PR 첫 페이지(GitHub 최대 100개)만 본다. 동기화 한 번에 GitHub 호출 1회.
const AUTO_LINK_PULLS_PER_PAGE = 100;

const isFinished = (state: GithubLinkState) =>
  state === GithubLinkState.CLOSED || state === GithubLinkState.MERGED;

/** 자동 인식으로 새로 만들 매핑 한 건 */
interface AutoLinkCandidate {
  taskId: string;
  issuePrNumber: number;
  state: GithubLinkState;
}

/**
 * 수동 GitHub 동기화 (대시보드의 동기화 버튼).
 * 1. 프로젝트 멤버·연동 저장소·GitHub 토큰 확인 (GithubService.getRepositoryContext)
 * 2. 매핑된 Issue/PR마다 현재 상태를 GitHub에서 다시 조회
 * 3. 최근 PR의 본문·브랜치에서 Task 표기를 찾아 아직 매핑되지 않은 PR을 자동 매핑 (10회차, task-reference.ts)
 * 4. 한 트랜잭션에서 매핑 상태·lastSyncedAt, 자동 매핑, 완료 Task, Project.lastSyncedAt, 오늘 진행률 스냅샷을 저장
 *
 * Task 완료 규칙: 연결된 Issue/PR이 모두 CLOSED 또는 MERGED이면 Task를 DONE으로 올린다.
 * 다시 열린 Issue로 Task를 되돌리지는 않는다 (완료 취소는 사람이 판단한다, TasksService 규칙과 같다).
 * GitHub 조회는 트랜잭션 밖에서 먼저 끝내므로, 도중에 실패하면 아무것도 저장하지 않는다.
 * 같은 프로젝트의 동기화가 이미 돌고 있으면 SYNC_IN_PROGRESS(409)로 거절한다(버튼 연타 방지).
 */
@Injectable()
export class SyncsService {
  /** 동기화 중인 프로젝트. 서버 인스턴스가 하나(Render)라 메모리로 충분하다. */
  private readonly running = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly github: GithubService,
    private readonly tasksService: TasksService,
    private readonly snapshots: ProgressSnapshotsService,
  ) {}

  async sync(projectId: string, userId: string): Promise<SyncResultDto> {
    if (this.running.has(projectId)) {
      throw new ConflictException({
        errorCode: ErrorCode.SYNC_IN_PROGRESS,
        message: '이 프로젝트의 동기화가 이미 진행 중입니다. 잠시 후 결과를 확인해 주세요.',
      });
    }
    this.running.add(projectId);
    try {
      return await this.runSync(projectId, userId);
    } finally {
      this.running.delete(projectId);
    }
  }

  private async runSync(projectId: string, userId: string): Promise<SyncResultDto> {
    const context = await this.github.getRepositoryContext(projectId, userId);
    const links = await this.prisma.githubLink.findMany({ where: { projectId } });

    const states = await this.fetchStates(context, links);
    const autoLinks = await this.findAutoLinks(context, projectId, links);
    const syncedAt = new Date();

    const { completedTaskIds, autoLinkedCount } = await this.prisma.$transaction(async (tx) => {
      // 같은 상태끼리 묶어 한 번에 갱신한다(매핑 수만큼 UPDATE를 보내지 않도록, 10회차 성능 점검).
      for (const [state, ids] of this.groupByState(states)) {
        await tx.githubLink.updateMany({
          where: { id: { in: ids } },
          data: { state, lastSyncedAt: syncedAt },
        });
      }

      const newLinks = await this.saveAutoLinks(tx, projectId, autoLinks, syncedAt);
      const candidates = this.findCompletableTaskIds(links, states, newLinks);
      const completed = await this.tasksService.completeTasksFromGithub(tx, projectId, candidates);

      await tx.project.update({ where: { id: projectId }, data: { lastSyncedAt: syncedAt } });
      await this.snapshots.recordToday(projectId, syncedAt, tx);
      return { completedTaskIds: completed, autoLinkedCount: newLinks.length };
    });

    return {
      syncedAt: syncedAt.toISOString(),
      updatedTaskCount: completedTaskIds.length,
      syncedLinkCount: states.size,
      autoLinkedCount,
    };
  }

  /**
   * 매핑별 최신 상태. GitHub에서 삭제됐거나 다른 저장소로 옮겨진 항목(GITHUB_ITEM_NOT_FOUND)은
   * 결과에서 빠지고 기존 저장값을 그대로 둔다. 토큰 만료·호출 한도 같은 다른 오류는 동기화 전체를 실패시킨다.
   */
  private async fetchStates(
    context: GithubRepositoryContext,
    links: GithubLink[],
  ): Promise<Map<string, GithubLinkState>> {
    const states = new Map<string, GithubLinkState>();

    for (let start = 0; start < links.length; start += GITHUB_CONCURRENCY) {
      const batch = links.slice(start, start + GITHUB_CONCURRENCY);
      await Promise.all(
        batch.map(async (link) => {
          try {
            states.set(
              link.id,
              await this.github.getRepositoryItemState(context, link.type, link.issuePrNumber),
            );
          } catch (error) {
            if (!this.isItemNotFound(error)) throw error;
          }
        }),
      );
    }
    return states;
  }

  /**
   * 최근 수정된 PR 중 본문·브랜치에 이 프로젝트의 Task id가 적혀 있고 아직 매핑되지 않은 PR을 고른다.
   * 한 PR에 Task가 여러 개 적혀 있으면 첫 번째(본문 → 브랜치 순)만 쓴다. 같은 PR은 한 Task에만 매핑한다는
   * 수동 매핑 규칙(LINK_ALREADY_EXISTS)과 같다. 매핑이 이미 있는 PR은 Task가 달라도 건드리지 않는다.
   */
  private async findAutoLinks(
    context: GithubRepositoryContext,
    projectId: string,
    links: GithubLink[],
  ): Promise<AutoLinkCandidate[]> {
    const pulls = await this.github.requestRepository<GithubPullResponse[]>(context, '/pulls', {
      state: 'all',
      sort: 'updated',
      direction: 'desc',
      per_page: AUTO_LINK_PULLS_PER_PAGE,
    });

    const referenced = pulls
      .map((pull) => ({
        pull,
        taskIds: extractTaskReferences({ body: pull.body, branch: pull.head?.ref }),
      }))
      .filter(({ taskIds }) => taskIds.length > 0);
    if (referenced.length === 0) return [];

    const linkedPulls = new Set(
      links.filter((link) => link.type === GithubLinkType.PR).map((link) => link.issuePrNumber),
    );
    const projectTaskIds = new Set(
      (
        await this.prisma.task.findMany({
          where: { projectId, id: { in: [...new Set(referenced.flatMap((item) => item.taskIds))] } },
          select: { id: true },
        })
      ).map((task) => task.id),
    );

    const candidates: AutoLinkCandidate[] = [];
    for (const { pull, taskIds } of referenced) {
      if (linkedPulls.has(pull.number)) continue;
      const taskId = taskIds.find((id) => projectTaskIds.has(id));
      if (!taskId) continue;
      linkedPulls.add(pull.number);
      candidates.push({ taskId, issuePrNumber: pull.number, state: toGithubPullDto(pull).state });
    }
    return candidates;
  }

  /**
   * 자동 매핑을 저장한다. GitHub 조회 뒤 그 사이에 손으로 매핑된 PR, 지워진 Task는 건너뛴다
   * (같은 PR은 프로젝트에서 한 Task에만 매핑한다). 실제로 저장한 매핑을 돌려준다.
   */
  private async saveAutoLinks(
    tx: Prisma.TransactionClient,
    projectId: string,
    candidates: AutoLinkCandidate[],
    syncedAt: Date,
  ): Promise<AutoLinkCandidate[]> {
    if (candidates.length === 0) return [];

    const taken = new Set(
      (
        await tx.githubLink.findMany({
          where: {
            projectId,
            type: GithubLinkType.PR,
            issuePrNumber: { in: candidates.map((link) => link.issuePrNumber) },
          },
          select: { issuePrNumber: true },
        })
      ).map((link) => link.issuePrNumber),
    );
    const existingTasks = new Set(
      (
        await tx.task.findMany({
          where: { projectId, id: { in: candidates.map((link) => link.taskId) } },
          select: { id: true },
        })
      ).map((task) => task.id),
    );
    const newLinks = candidates.filter(
      (link) => !taken.has(link.issuePrNumber) && existingTasks.has(link.taskId),
    );
    if (newLinks.length === 0) return [];

    await tx.githubLink.createMany({
      data: newLinks.map((link) => ({
        projectId,
        taskId: link.taskId,
        issuePrNumber: link.issuePrNumber,
        type: GithubLinkType.PR,
        state: link.state,
        lastSyncedAt: syncedAt,
      })),
    });
    return newLinks;
  }

  /**
   * Task 단위로 묶어서, 연결된 매핑이 모두 끝난 Task만 고른다. 상태를 확인하지 못한 매핑은 저장값으로 판단한다.
   * 이번에 자동 매핑한 PR도 함께 본다(이미 병합된 PR을 연결하면 바로 완료될 수 있다).
   */
  private findCompletableTaskIds(
    links: GithubLink[],
    states: Map<string, GithubLinkState>,
    newLinks: AutoLinkCandidate[],
  ): string[] {
    const finishedByTask = new Map<string, boolean>();
    const add = (taskId: string, state: GithubLinkState) =>
      finishedByTask.set(taskId, (finishedByTask.get(taskId) ?? true) && isFinished(state));

    for (const link of links) {
      if (link.taskId) add(link.taskId, states.get(link.id) ?? link.state);
    }
    for (const link of newLinks) add(link.taskId, link.state);
    return [...finishedByTask].filter(([, finished]) => finished).map(([taskId]) => taskId);
  }

  private groupByState(states: Map<string, GithubLinkState>): Map<GithubLinkState, string[]> {
    const groups = new Map<GithubLinkState, string[]>();
    for (const [id, state] of states) groups.set(state, [...(groups.get(state) ?? []), id]);
    return groups;
  }

  private isItemNotFound(error: unknown): boolean {
    if (!(error instanceof HttpException)) return false;
    const response = error.getResponse();
    return (
      typeof response === 'object' &&
      (response as { errorCode?: string }).errorCode === ErrorCode.GITHUB_ITEM_NOT_FOUND
    );
  }
}
