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
  /** 예: https://api.github.com/repos/owner/repo. 단건 조회에서 소속 저장소 확인에 쓴다 */
  repository_url?: string;
}

/** 필드명은 UserProfileDto(githubId/githubLogin/profileUrl)와 맞춘다 */
export interface GithubAssigneeDto {
  githubId: string;
  githubLogin: string;
  profileUrl: string;
}

/**
 * Issue/PR assignee. GitHub 사용자 정보에 프로젝트 내부 사용자 id를 더한다.
 * 저장소 owner 등 다른 GitHub 사용자 응답은 바뀌지 않도록 GithubAssigneeDto와 분리한다.
 */
export interface GithubIssueAssigneeDto extends GithubAssigneeDto {
  /** User.githubId가 일치하는 프로젝트 소유자·멤버의 User.id. 비멤버·미가입 사용자는 null */
  userId: string | null;
}

export interface GithubIssueDto {
  number: number;
  title: string;
  /** GithubLink와 같은 상태값 체계를 쓴다. Issue에는 MERGED가 없다. */
  state: typeof GithubLinkState.OPEN | typeof GithubLinkState.CLOSED;
  htmlUrl: string;
  assignees: GithubIssueAssigneeDto[];
}

export const toGithubAssigneeDto = (user: GithubUserResponse): GithubAssigneeDto => ({
  githubId: String(user.id),
  githubLogin: user.login,
  profileUrl: user.avatar_url,
});

/** userId는 프로젝트 멤버 정보가 필요하므로 GithubService가 채운다 */
export const toGithubIssueAssigneeDto = (user: GithubUserResponse): GithubIssueAssigneeDto => ({
  ...toGithubAssigneeDto(user),
  userId: null,
});

export const toGithubIssueDto = (issue: GithubIssueResponse): GithubIssueDto => ({
  number: issue.number,
  title: issue.title,
  state: issue.state === 'closed' ? GithubLinkState.CLOSED : GithubLinkState.OPEN,
  htmlUrl: issue.html_url,
  assignees: (issue.assignees ?? []).map(toGithubIssueAssigneeDto),
});
