import { GithubLinkState } from '@prisma/client';
import {
  GithubIssueAssigneeDto,
  GithubUserResponse,
  toGithubIssueAssigneeDto,
} from './github-issue.dto';

/** GitHub Pulls API 응답 중 실제로 사용하는 필드만 정의 */
export interface GithubPullResponse {
  number: number;
  title: string;
  state: 'open' | 'closed';
  html_url: string;
  assignees?: GithubUserResponse[] | null;
  /** merge되지 않고 닫힌 PR은 null. Pulls API의 state에는 merged가 없어 이 값으로 구분한다 */
  merged_at: string | null;
  /** PR이 merge될 저장소. 단건 조회에서 소속 저장소 확인에 쓴다 */
  base?: { repo?: { full_name: string } | null };
  /** PR 본문. 동기화의 매핑 자동 인식(`Task: <taskId>`)에 쓴다 (팀원 A, 10회차) */
  body?: string | null;
  /**
   * PR 브랜치와 출처 저장소. 동기화의 매핑 자동 인식(`task/<taskId>-설명`)에 쓴다 (팀원 A, 10회차).
   * repo는 포크 여부 판정에 쓴다(11회차). 포크 저장소가 삭제되면 null이다.
   */
  head?: { ref?: string | null; repo?: { full_name: string; fork?: boolean } | null } | null;
  /** PR 작성자. 매핑 추천에 표시한다 (팀원 A, 11회차) */
  user?: { login?: string | null } | null;
  /** 작성자와 저장소의 관계(OWNER·MEMBER·COLLABORATOR·CONTRIBUTOR·NONE 등). 외부 기여자 구분에 쓴다 (11회차) */
  author_association?: string | null;
  /** ISO 8601. 커밋 push·리뷰·댓글·병합 등 GitHub 쪽 활동이 있으면 바뀐다. 정체 판정용으로 동기화가 저장한다(11회차 B) */
  updated_at?: string | null;
}

export interface GithubPullDto {
  number: number;
  title: string;
  state: GithubLinkState;
  htmlUrl: string;
  assignees: GithubIssueAssigneeDto[];
}

const toGithubPullState = (pull: GithubPullResponse): GithubLinkState => {
  if (pull.state === 'open') return GithubLinkState.OPEN;
  return pull.merged_at ? GithubLinkState.MERGED : GithubLinkState.CLOSED;
};

export const toGithubPullDto = (pull: GithubPullResponse): GithubPullDto => ({
  number: pull.number,
  title: pull.title,
  state: toGithubPullState(pull),
  htmlUrl: pull.html_url,
  assignees: (pull.assignees ?? []).map(toGithubIssueAssigneeDto),
});
