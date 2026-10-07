import { GithubLinkState } from '@prisma/client';

/** GitHub REST API 응답 중 실제로 사용하는 필드만 정의 */
export interface GithubUserResponse {
  id: number;
  login: string;
  avatar_url: string;
}

export interface GithubIssueResponse {
  number: number;
  title: string;
  state: 'open' | 'closed';
  html_url: string;
  assignees?: GithubUserResponse[] | null;
  /** Issues API는 PR도 함께 돌려주며, PR인 항목에만 이 필드가 있다 */
  pull_request?: unknown;
}

/** 필드명은 UserProfileDto(githubId/githubLogin/profileUrl)와 맞춘다 */
export interface GithubAssigneeDto {
  githubId: string;
  githubLogin: string;
  profileUrl: string;
}

export interface GithubIssueDto {
  number: number;
  title: string;
  /** GithubLink와 같은 상태값 체계를 쓴다. Issue에는 MERGED가 없다. */
  state: typeof GithubLinkState.OPEN | typeof GithubLinkState.CLOSED;
  htmlUrl: string;
  assignees: GithubAssigneeDto[];
}

export const toGithubAssigneeDto = (user: GithubUserResponse): GithubAssigneeDto => ({
  githubId: String(user.id),
  githubLogin: user.login,
  profileUrl: user.avatar_url,
});

export const toGithubIssueDto = (issue: GithubIssueResponse): GithubIssueDto => ({
  number: issue.number,
  title: issue.title,
  state: issue.state === 'closed' ? GithubLinkState.CLOSED : GithubLinkState.OPEN,
  htmlUrl: issue.html_url,
  assignees: (issue.assignees ?? []).map(toGithubAssigneeDto),
});
