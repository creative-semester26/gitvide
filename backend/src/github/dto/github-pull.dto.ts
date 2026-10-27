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
