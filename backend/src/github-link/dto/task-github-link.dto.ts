import { GithubLink, GithubLinkState, GithubLinkType } from '@prisma/client';

/**
 * 매핑 API의 Issue/PR 구분값. 프론트 3주차 명세(목 API)와 같은 소문자를 쓴다.
 * DB에는 Prisma enum(GithubLinkType: ISSUE/PR)으로 저장한다.
 */
export type GithubItemType = 'issue' | 'pr';

/** POST /tasks/:taskId/github-links 요청 본문 */
export interface CreateTaskGithubLinkDto {
  itemType: GithubItemType;
  githubItemNumber: number;
}

/** 매핑 API 응답 한 건. 필드명은 프론트 TaskGithubLink 타입과 맞춘다. */
export interface TaskGithubLinkDto {
  id: string;
  projectId: string;
  /** Task가 삭제되면 null(프로젝트 단위 매핑으로 남는다, docs/api/api-tasks.md) */
  taskId: string | null;
  itemType: GithubItemType;
  githubItemNumber: number;
  /** 매핑 등록·동기화 시점에 GitHub에서 확인한 상태 */
  githubState: GithubLinkState;
  /** ISO 8601. API로 등록한 매핑은 등록 시각, API 이전에 저장된 매핑은 null일 수 있다 */
  lastSyncedAt: string | null;
}

export const ITEM_TYPE_TO_LINK_TYPE: Record<GithubItemType, GithubLinkType> = {
  issue: GithubLinkType.ISSUE,
  pr: GithubLinkType.PR,
};

export const toTaskGithubLinkDto = (link: GithubLink): TaskGithubLinkDto => ({
  id: link.id,
  projectId: link.projectId,
  taskId: link.taskId,
  itemType: link.type === GithubLinkType.ISSUE ? 'issue' : 'pr',
  githubItemNumber: link.issuePrNumber,
  githubState: link.state,
  lastSyncedAt: link.lastSyncedAt?.toISOString() ?? null,
});
