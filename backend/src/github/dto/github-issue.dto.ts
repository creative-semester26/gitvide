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
  /** 본문(Markdown). 작성하지 않은 Issue는 null이다. 저장소 분석(toGithubIssueAnalysisDto)에서만 쓴다 */
  body?: string | null;
  /** GitHub은 label을 객체로 주지만 문자열로 오는 경우도 문서에 있어 둘 다 받는다 */
  labels?: Array<string | { name?: string | null }> | null;
  /** ISO 8601. 댓글·상태 변경 등 GitHub 쪽 활동이 있으면 바뀐다. 정체 판정용으로 동기화가 저장한다(11회차 B) */
  updated_at?: string | null;
}

/**
 * GitHub 응답의 updated_at을 Date로 바꾼다. 없거나 형식이 잘못되면 null(모름)이다.
 * GithubLink.githubUpdatedAt에 저장해 정체 판정의 "마지막 활동"으로 쓴다(11회차 B, backend/docs/stalled-task-criteria.md).
 */
export const toGithubUpdatedAt = (value: unknown): Date | null => {
  if (typeof value !== 'string' || !value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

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

/**
 * 저장소 분석(기존 레포에서 Task Tree 만들기)용 열린 Issue. 공개 API 응답(GithubIssueDto)과 분리해
 * GET /projects/:projectId/github/issues 응답 형식에 본문이 섞이지 않게 한다.
 */
export interface GithubIssueAnalysisDto {
  number: number;
  title: string;
  /** 앞뒤 공백을 지운 본문. 본문이 없거나 공백뿐이면 빈 문자열이다 */
  body: string;
  htmlUrl: string;
  labels: string[];
}

const toLabelName = (label: string | { name?: string | null }): string =>
  (typeof label === 'string' ? label : (label?.name ?? '')).trim();

export const toGithubIssueAnalysisDto = (issue: GithubIssueResponse): GithubIssueAnalysisDto => ({
  number: issue.number,
  title: issue.title,
  body: issue.body?.trim() ?? '',
  htmlUrl: issue.html_url,
  labels: (issue.labels ?? []).map(toLabelName).filter((name) => name.length > 0),
});
