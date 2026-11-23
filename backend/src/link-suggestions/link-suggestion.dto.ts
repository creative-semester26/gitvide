import { GithubLinkState, LinkSuggestionReason } from '@prisma/client';

/** GET /projects/:projectId/link-suggestions 한 건 (D의 제안 계약 `docs/handoff/2026-11-link-suggestions-proposal.md`) */
export interface LinkSuggestionDto {
  id: string;
  itemType: 'pr';
  githubItemNumber: number;
  title: string;
  htmlUrl: string;
  author: string | null;
  authorAssociation: string | null;
  headRepoIsFork: boolean;
  branch: string | null;
  githubState: GithubLinkState;
  taskId: string;
  taskTitle: string;
  reason: LinkSuggestionReason;
  /** 12회차 B: CONTENT 추천의 근거 낱말(Task 제목에 쓰인 모양). BODY·BRANCH 추천은 빈 배열 */
  matchedTerms: string[];
}

export interface LinkSuggestionRow {
  id: string;
  issuePrNumber: number;
  title: string;
  htmlUrl: string;
  author: string | null;
  authorAssociation: string | null;
  headRepoIsFork: boolean;
  branch: string | null;
  githubState: GithubLinkState;
  taskId: string;
  reason: LinkSuggestionReason;
  /** 컬럼 기본값은 빈 배열이다. 컬럼이 생기기 전 데이터·테스트 픽스처에는 없을 수 있다 */
  matchedTerms?: string[] | null;
  task: { title: string };
}

export const toLinkSuggestionDto = (row: LinkSuggestionRow): LinkSuggestionDto => ({
  id: row.id,
  itemType: 'pr',
  githubItemNumber: row.issuePrNumber,
  title: row.title,
  htmlUrl: row.htmlUrl,
  author: row.author,
  authorAssociation: row.authorAssociation,
  headRepoIsFork: row.headRepoIsFork,
  branch: row.branch,
  githubState: row.githubState,
  taskId: row.taskId,
  taskTitle: row.task.title,
  reason: row.reason,
  matchedTerms: row.matchedTerms ?? [],
});
