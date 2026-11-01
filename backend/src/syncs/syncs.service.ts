import { HttpException, Injectable } from '@nestjs/common';
import { GithubLink, GithubLinkState } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { GithubRepositoryContext, GithubService } from '../github/github.service';
import { PrismaService } from '../prisma/prisma.service';
import { TasksService } from '../tasks/tasks.service';
import { SyncResultDto } from './dto/sync-result.dto';

// 매핑마다 GitHub를 한 번씩 부르므로, 한꺼번에 몰리지 않게 동시에 보내는 요청 수를 제한한다.
const GITHUB_CONCURRENCY = 5;

const isFinished = (state: GithubLinkState) =>
  state === GithubLinkState.CLOSED || state === GithubLinkState.MERGED;

/**
 * 수동 GitHub 동기화 (대시보드의 동기화 버튼).
 * 1. 프로젝트 멤버·연동 저장소·GitHub 토큰 확인 (GithubService.getRepositoryContext)
 * 2. 매핑된 Issue/PR마다 현재 상태를 GitHub에서 다시 조회
 * 3. 한 트랜잭션에서 매핑 상태·lastSyncedAt, 완료 Task, Project.lastSyncedAt을 저장
 *
 * Task 완료 규칙: 연결된 Issue/PR이 모두 CLOSED 또는 MERGED이면 Task를 DONE으로 올린다.
 * 다시 열린 Issue로 Task를 되돌리지는 않는다 (완료 취소는 사람이 판단한다, TasksService 규칙과 같다).
 * GitHub 조회는 트랜잭션 밖에서 먼저 끝내므로, 도중에 실패하면 아무것도 저장하지 않는다.
 */
@Injectable()
export class SyncsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly github: GithubService,
    private readonly tasksService: TasksService,
  ) {}

  async sync(projectId: string, userId: string): Promise<SyncResultDto> {
    const context = await this.github.getRepositoryContext(projectId, userId);
    const links = await this.prisma.githubLink.findMany({ where: { projectId } });

    const states = await this.fetchStates(context, links);
    const syncedAt = new Date();

    const completedTaskIds = await this.prisma.$transaction(async (tx) => {
      for (const link of links) {
        const state = states.get(link.id);
        if (!state) continue;
        await tx.githubLink.update({
          where: { id: link.id },
          data: { state, lastSyncedAt: syncedAt },
        });
      }

      const candidates = this.findCompletableTaskIds(links, states);
      const completed = await this.tasksService.completeTasksFromGithub(tx, projectId, candidates);

      await tx.project.update({ where: { id: projectId }, data: { lastSyncedAt: syncedAt } });
      return completed;
    });

    return {
      syncedAt: syncedAt.toISOString(),
      updatedTaskCount: completedTaskIds.length,
      syncedLinkCount: states.size,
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

  /** Task 단위로 묶어서, 연결된 매핑이 모두 끝난 Task만 고른다. 상태를 확인하지 못한 매핑은 저장값으로 판단한다. */
  private findCompletableTaskIds(
    links: GithubLink[],
    states: Map<string, GithubLinkState>,
  ): string[] {
    const finishedByTask = new Map<string, boolean>();
    for (const link of links) {
      if (!link.taskId) continue;
      const finished = isFinished(states.get(link.id) ?? link.state);
      finishedByTask.set(link.taskId, (finishedByTask.get(link.taskId) ?? true) && finished);
    }
    return [...finishedByTask].filter(([, finished]) => finished).map(([taskId]) => taskId);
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
