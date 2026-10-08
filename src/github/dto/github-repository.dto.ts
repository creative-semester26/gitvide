import { GithubAssigneeDto, GithubUserResponse, toGithubAssigneeDto } from './github-issue.dto';

/** GitHub /user/repos 응답 중 실제로 사용하는 필드만 정의 */
export interface GithubRepositoryResponse {
  id: number;
  name: string;
  full_name: string;
  private: boolean;
  html_url: string;
  owner: GithubUserResponse;
  /** 인증된 사용자 기준 권한. 사용자 토큰으로 조회하면 항상 포함되지만 방어적으로 optional 처리 */
  permissions?: GithubRepositoryPermissions;
}

export interface GithubRepositoryPermissions {
  admin: boolean;
  push: boolean;
  pull: boolean;
}

export interface GithubRepositoryDto {
  githubId: string;
  name: string;
  /** Project.repositoryFullName에 그대로 저장할 수 있는 owner/repo 값 */
  fullName: string;
  private: boolean;
  htmlUrl: string;
  /** Issue/PR assignee와 같은 GitHub 사용자 형태(githubId/githubLogin/profileUrl) */
  owner: GithubAssigneeDto;
  permissions: GithubRepositoryPermissions;
}

/** PUT /projects/:projectId/github/repository 요청 본문 */
export interface ConnectGithubRepositoryDto {
  repositoryFullName: string;
}

export interface ConnectedGithubRepositoryDto {
  projectId: string;
  /** GitHub가 돌려준 정식 full_name (입력값과 대소문자·이름이 다를 수 있다) */
  repositoryFullName: string;
  repository: GithubRepositoryDto;
}

export const toGithubRepositoryDto = (repo: GithubRepositoryResponse): GithubRepositoryDto => ({
  githubId: String(repo.id),
  name: repo.name,
  fullName: repo.full_name,
  private: repo.private,
  htmlUrl: repo.html_url,
  owner: toGithubAssigneeDto(repo.owner),
  permissions: {
    admin: repo.permissions?.admin ?? false,
    push: repo.permissions?.push ?? false,
    pull: repo.permissions?.pull ?? false,
  },
});
