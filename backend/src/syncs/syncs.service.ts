import { ConflictException, HttpException, Injectable } from '@nestjs/common';
import {
  GithubLink,
  GithubLinkState,
  GithubLinkType,
  LinkSuggestionReason,
  LinkSuggestionStatus,
  Prisma,
} from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { GithubPullResponse, toGithubPullDto } from '../github/dto/github-pull.dto';
import { GithubItemStatus, GithubRepositoryContext, GithubService } from '../github/github.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProgressSnapshotsService } from '../snapshots/progress-snapshots.service';
import { TasksService } from '../tasks/tasks.service';
import { findContentMatch } from './content-match';
import { SyncResultDto } from './dto/sync-result.dto';
import { extractTaskReferences } from './task-reference';

// 매핑마다 GitHub를 한 번씩 부르므로, 한꺼번에 몰리지 않게 동시에 보내는 요청 수를 제한한다.
const GITHUB_CONCURRENCY = 5;
// 매핑 자동 인식은 최근 수정된 PR 첫 페이지(GitHub 최대 100개)만 본다. 동기화 한 번에 GitHub 호출 1회.
const AUTO_LINK_PULLS_PER_PAGE = 100;

const isFinished = (state: GithubLinkState) =>
  state === GithubLinkState.CLOSED || state === GithubLinkState.MERGED;

/**
 * 병합 없이 닫힌 PR(거절·포기). 일을 끝냈다는 증거가 아니므로 완료 판정에 넣지 않는다(12회차).
 * "안 끝난 항목"으로 세지도 않는다. 그러면 거절 뒤 새 PR이 병합돼도 사람이 연결을 풀기 전까지 Task가 끝나지 않는다.
 */
const isAbandonedPull = (type: GithubLinkType, state: GithubLinkState) =>
  type === GithubLinkType.PR && state === GithubLinkState.CLOSED;

/**
 * 다른 저장소(포크)에서 온 PR인가. 포크 저장소가 삭제되어 출처를 알 수 없는 PR도 포크로 본다(보수적으로).
 * 출처 정보가 응답에 없으면 확인할 수 없으므로 포크가 아닌 것으로 둔다.
 */
const isForkPull = (pull: GithubPullResponse): boolean => {
  if (!pull.head) return false;
  const headRepo = pull.head.repo;
  if (headRepo === null) return true;
  if (!headRepo) return false;
  const baseRepo = pull.base?.repo?.full_name;
  return headRepo.fork === true || (baseRepo !== undefined && headRepo.full_name !== baseRepo);
};

/** 자동 인식으로 새로 남길 매핑 추천 한 건 */
interface SuggestionCandidate {
  taskId: string;
  issuePrNumber: number;
  title: string;
  htmlUrl: string;
  author: string | null;
  authorAssociation: string | null;
  headRepoIsFork: boolean;
  branch: string | null;
  state: GithubLinkState;
  reason: LinkSuggestionReason;
  /** CONTENT 추천의 근거 낱말. BODY·BRANCH 추천은 빈 배열 */
  matchedTerms: string[];
}

/** 한 번의 updateMany로 함께 갱신할 매핑 묶음 */
interface LinkUpdateGroup {
  state: GithubLinkState;
  /** 값이 있으면 이 묶음의 githubUpdatedAt을 이 값으로 바꾼다. null이면 githubUpdatedAt은 건드리지 않는다 */
  githubUpdatedAt: Date | null;
  ids: string[];
}

/**
 * 수동 GitHub 동기화 (대시보드의 동기화 버튼).
 * 1. 프로젝트 멤버·연동 저장소·GitHub 토큰 확인 (GithubService.getRepositoryContext)
 * 2. 매핑된 Issue/PR마다 현재 상태를 GitHub에서 다시 조회
 * 3. 최근 PR의 본문·브랜치에서 Task 표기를 찾아 아직 매핑되지 않은 PR을 매핑 **추천**으로 저장 (task-reference.ts)
 *    — 10회차에는 바로 매핑했지만, 공개 저장소에서 외부인이 Task id를 적은 PR을 열고 닫는 것만으로 Task가
 *    완료되는 문제(2026-11-13 보안 검토)가 있어 11회차에 추천으로 바꿨다. 팀원이 수락해야 매핑이 된다.
 *    12회차 B: Task 표기가 없는 열린 PR은 제목·본문 내용으로도 추천한다(CONTENT, findSuggestions 참고).
 * 4. 한 트랜잭션에서 매핑 상태·lastSyncedAt, 추천, 완료 Task, Project.lastSyncedAt, 오늘 진행률 스냅샷을 저장
 *
 * 매핑의 GitHub updated_at은 githubUpdatedAt에 저장한다(11회차 B, 정체 판정용). 같은 GitHub 응답에서 읽으므로
 * 호출은 늘지 않는다. GitHub 쪽 값이 저장값과 다를 때만 쓰므로, 활동이 없으면 기존처럼 상태별로 한 번씩만 갱신한다.
 *
 * Task 완료 규칙: 연결된 Issue는 CLOSED, PR은 MERGED이면 끝난 것으로 보고, 모두 끝난 Task를 DONE으로 올린다.
 * 병합 없이 닫힌 PR은 완료 판정에서 뺀다(12회차, findCompletableTaskIds).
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

    const statuses = await this.fetchStates(context, links);
    const states = new Map([...statuses].map(([id, status]) => [id, status.state] as const));
    const suggestions = await this.findSuggestions(context, projectId, links);
    const syncedAt = new Date();

    const { completedTaskIds, suggestedCount } = await this.prisma.$transaction(async (tx) => {
      // 같은 상태끼리 묶어 한 번에 갱신한다(매핑 수만큼 UPDATE를 보내지 않도록, 10회차 성능 점검).
      // GitHub updated_at이 바뀐 매핑만 그 값별로 따로 묶는다(11회차 B).
      for (const group of this.groupUpdates(links, statuses)) {
        await tx.githubLink.updateMany({
          where: { id: { in: group.ids } },
          data: {
            state: group.state,
            lastSyncedAt: syncedAt,
            ...(group.githubUpdatedAt ? { githubUpdatedAt: group.githubUpdatedAt } : {}),
          },
        });
      }

      const created = await this.saveSuggestions(tx, projectId, suggestions);
      const candidates = this.findCompletableTaskIds(links, states);
      const completed = await this.tasksService.completeTasksFromGithub(tx, projectId, candidates);

      await tx.project.update({ where: { id: projectId }, data: { lastSyncedAt: syncedAt } });
      await this.snapshots.recordToday(projectId, syncedAt, tx);
      return { completedTaskIds: completed, suggestedCount: created };
    });

    return {
      syncedAt: syncedAt.toISOString(),
      updatedTaskCount: completedTaskIds.length,
      syncedLinkCount: states.size,
      suggestedCount,
    };
  }

  /**
   * 매핑별 최신 상태. GitHub에서 삭제됐거나 다른 저장소로 옮겨진 항목(GITHUB_ITEM_NOT_FOUND)은
   * 결과에서 빠지고 기존 저장값을 그대로 둔다. 토큰 만료·호출 한도 같은 다른 오류는 동기화 전체를 실패시킨다.
   */
  private async fetchStates(
    context: GithubRepositoryContext,
    links: GithubLink[],
  ): Promise<Map<string, GithubItemStatus>> {
    const states = new Map<string, GithubItemStatus>();

    for (let start = 0; start < links.length; start += GITHUB_CONCURRENCY) {
      const batch = links.slice(start, start + GITHUB_CONCURRENCY);
      await Promise.all(
        batch.map(async (link) => {
          try {
            states.set(
              link.id,
              await this.github.getRepositoryItemStatus(context, link.type, link.issuePrNumber),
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
   * 최근 수정된 PR 중 본문·브랜치에 이 프로젝트의 Task id가 적혀 있고 아직 매핑되지 않은 PR을 추천 후보로 고른다.
   * 한 PR에 Task가 여러 개 적혀 있으면 첫 번째(본문 → 브랜치 순)만 쓴다. 같은 PR은 한 Task에만 매핑한다는
   * 수동 매핑 규칙(LINK_ALREADY_EXISTS)과 같다. 매핑이 이미 있는 PR은 Task가 달라도 건드리지 않는다.
   * 작성자·포크 여부를 함께 남겨, 화면이 외부 기여자 PR을 경고할 수 있게 한다.
   *
   * 12회차 B: Task 표기가 **없는 열린** PR은 제목·본문과 Task 제목의 내용 유사도로 추천한다(CONTENT, content-match.ts).
   * - 표기가 있으면 표기만 따른다. 표기한 id가 이 프로젝트 Task가 아니어도 내용으로 대신 고르지 않는다(작성자 의도 존중).
   * - 닫힌·병합된 PR은 내용으로 추천하지 않는다. 처음 동기화에서 지난 PR이 한꺼번에 추천되거나,
   *   수락하자마자 Task가 완료되는 일을 막는다.
   * - 미완료 리프 Task만, 애매하면 추천하지 않는다(findContentMatch). GitHub 호출은 늘지 않는다.
   */
  private async findSuggestions(
    context: GithubRepositoryContext,
    projectId: string,
    links: GithubLink[],
  ): Promise<SuggestionCandidate[]> {
    const pulls = await this.github.requestRepository<GithubPullResponse[]>(context, '/pulls', {
      state: 'all',
      sort: 'updated',
      direction: 'desc',
      per_page: AUTO_LINK_PULLS_PER_PAGE,
    });

    const linkedPulls = new Set(
      links.filter((link) => link.type === GithubLinkType.PR).map((link) => link.issuePrNumber),
    );
    const withReferences = pulls.map((pull) => ({
      pull,
      taskIds: extractTaskReferences({ body: pull.body, branch: pull.head?.ref }),
    }));
    const referenced = withReferences.filter(({ taskIds }) => taskIds.length > 0);
    const unreferencedOpen = withReferences
      .filter(({ pull, taskIds }) => taskIds.length === 0 && pull.state === 'open' && !linkedPulls.has(pull.number))
      .map(({ pull }) => pull);
    if (referenced.length === 0 && unreferencedOpen.length === 0) return [];

    const candidates: SuggestionCandidate[] = [];
    if (referenced.length > 0) {
      const projectTaskIds = new Set(
        (
          await this.prisma.task.findMany({
            where: { projectId, id: { in: [...new Set(referenced.flatMap((item) => item.taskIds))] } },
            select: { id: true },
          })
        ).map((task) => task.id),
      );

      for (const { pull, taskIds } of referenced) {
        if (linkedPulls.has(pull.number)) continue;
        const taskId = taskIds.find((id) => projectTaskIds.has(id));
        if (!taskId) continue;
        linkedPulls.add(pull.number);

        const reason = extractTaskReferences({ body: pull.body }).includes(taskId)
          ? LinkSuggestionReason.BODY
          : LinkSuggestionReason.BRANCH;
        candidates.push({ ...this.toSuggestionDisplay(pull), taskId, reason, matchedTerms: [] });
      }
    }

    if (unreferencedOpen.length > 0) {
      const tasks = await this.prisma.task.findMany({
        where: { projectId },
        select: { id: true, parentId: true, title: true, status: true },
      });
      for (const pull of unreferencedOpen) {
        const match = findContentMatch({ title: pull.title, body: pull.body }, tasks);
        if (!match) continue;
        candidates.push({
          ...this.toSuggestionDisplay(pull),
          taskId: match.taskId,
          reason: LinkSuggestionReason.CONTENT,
          matchedTerms: match.matchedTerms,
        });
      }
    }
    return candidates;
  }

  /** 추천에 함께 남기는 PR 표시 값(작성자·포크 여부 포함) */
  private toSuggestionDisplay(pull: GithubPullResponse) {
    return {
      issuePrNumber: pull.number,
      title: pull.title,
      htmlUrl: pull.html_url,
      author: pull.user?.login ?? null,
      authorAssociation: pull.author_association ?? null,
      headRepoIsFork: isForkPull(pull),
      branch: pull.head?.ref ?? null,
      state: toGithubPullDto(pull).state,
    };
  }

  /**
   * 추천을 저장한다(자동으로 매핑하지 않는다). 같은 PR은 프로젝트에서 추천 한 건만 만든다.
   * - 이미 있는 추천이 확인 대기(PENDING)면 PR 제목·상태 같은 표시 값만 새로 고친다.
   * - 무시(DISMISSED)·수락(ACCEPTED)한 PR은 건드리지 않아 같은 추천이 되살아나지 않는다.
   * - GitHub 조회 뒤 그 사이에 손으로 매핑된 PR, 지워진 Task는 건너뛴다.
   * 새로 만든 추천 수를 돌려준다.
   */
  private async saveSuggestions(
    tx: Prisma.TransactionClient,
    projectId: string,
    candidates: SuggestionCandidate[],
  ): Promise<number> {
    if (candidates.length === 0) return 0;

    const numbers = candidates.map((item) => item.issuePrNumber);
    const taken = new Set(
      (
        await tx.githubLink.findMany({
          where: { projectId, type: GithubLinkType.PR, issuePrNumber: { in: numbers } },
          select: { issuePrNumber: true },
        })
      ).map((link) => link.issuePrNumber),
    );
    const existingTasks = new Set(
      (
        await tx.task.findMany({
          where: { projectId, id: { in: candidates.map((item) => item.taskId) } },
          select: { id: true },
        })
      ).map((task) => task.id),
    );
    const existingSuggestions = new Map(
      (
        await tx.linkSuggestion.findMany({
          where: { projectId, issuePrNumber: { in: numbers } },
          select: { id: true, issuePrNumber: true, status: true },
        })
      ).map((item) => [item.issuePrNumber, item]),
    );

    const toCreate: Prisma.LinkSuggestionCreateManyInput[] = [];
    for (const item of candidates) {
      if (taken.has(item.issuePrNumber) || !existingTasks.has(item.taskId)) continue;

      const display = {
        title: item.title,
        htmlUrl: item.htmlUrl,
        author: item.author,
        authorAssociation: item.authorAssociation,
        headRepoIsFork: item.headRepoIsFork,
        branch: item.branch,
        githubState: item.state,
        matchedTerms: item.matchedTerms,
      };
      const existing = existingSuggestions.get(item.issuePrNumber);
      if (!existing) {
        toCreate.push({
          projectId,
          taskId: item.taskId,
          issuePrNumber: item.issuePrNumber,
          reason: item.reason,
          ...display,
        });
      } else if (existing.status === LinkSuggestionStatus.PENDING) {
        await tx.linkSuggestion.update({
          where: { id: existing.id },
          data: { taskId: item.taskId, reason: item.reason, ...display },
        });
      }
    }
    if (toCreate.length === 0) return 0;

    // 같은 프로젝트의 동기화는 한 번에 하나만 돌지만, 서버가 여러 대로 늘어도 중복 추천이 생기지 않게 한다
    const { count } = await tx.linkSuggestion.createMany({ data: toCreate, skipDuplicates: true });
    return count;
  }

  /**
   * Task 단위로 묶어서, 연결된 매핑이 모두 끝난 Task만 고른다. 상태를 확인하지 못한 매핑은 저장값으로 판단한다.
   * Issue는 닫히면 끝난 것으로, PR은 병합돼야 끝난 것으로 본다. 병합 없이 닫힌 PR은 판정에서 뺀다(isAbandonedPull).
   * 그래서 거절된 PR만 연결된 Task는 완료되지 않는다(11회차까지는 닫힌 PR도 완료로 봤다).
   */
  private findCompletableTaskIds(
    links: GithubLink[],
    states: Map<string, GithubLinkState>,
  ): string[] {
    const finishedByTask = new Map<string, boolean>();

    for (const link of links) {
      if (!link.taskId) continue;
      const state = states.get(link.id) ?? link.state;
      if (isAbandonedPull(link.type, state)) continue;
      finishedByTask.set(link.taskId, (finishedByTask.get(link.taskId) ?? true) && isFinished(state));
    }
    return [...finishedByTask].filter(([, finished]) => finished).map(([taskId]) => taskId);
  }

  /**
   * 갱신할 매핑을 묶는다. 기본은 상태별 한 묶음(10회차와 같다).
   * GitHub updated_at이 저장값과 다른 매핑만 (상태, updated_at)별로 따로 묶어 그 값을 함께 쓴다.
   * GitHub가 updated_at을 주지 않으면(null) 저장값을 지우지 않고 그대로 둔다.
   * 활동이 없는 동기화에서는 쿼리 수가 기존과 같고, 배포 후 첫 동기화처럼 값이 모두 비어 있을 때만 매핑 수만큼 늘어난다.
   */
  private groupUpdates(
    links: GithubLink[],
    statuses: Map<string, GithubItemStatus>,
  ): LinkUpdateGroup[] {
    const stored = new Map(links.map((link) => [link.id, link.githubUpdatedAt ?? null] as const));
    const groups = new Map<string, LinkUpdateGroup>();
    for (const [id, { state, githubUpdatedAt }] of statuses) {
      const previous = stored.get(id) ?? null;
      const changed = githubUpdatedAt !== null && githubUpdatedAt.getTime() !== previous?.getTime();
      const value = changed ? githubUpdatedAt : null;
      const key = `${state}|${value?.toISOString() ?? ''}`;
      const group = groups.get(key) ?? { state, githubUpdatedAt: value, ids: [] };
      group.ids.push(id);
      groups.set(key, group);
    }
    return [...groups.values()];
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
