import { apiDelete, apiGet, apiPost, withQuery } from "@/lib/api";
import type {
  GithubItem,
  GithubItemType,
  RepoLink,
  Repository,
  TaskGithubLink,
} from "@/lib/domains/github";
import { mergeRecentActivity, DEFAULT_ACTIVITY_LIMIT } from "@/lib/github-activity";

/**
 * GitHub 연동 API 호출을 한곳에 모은다. 화면은 경로 문자열을 직접 쓰지 않는다.
 * 경로·쿼리·응답 형태가 바뀌면 이 파일만 고치면 되므로, MSW를 실제 백엔드로
 * 교체할 때 화면 수정 범위가 최소화된다(3주차 대조에서 나온 불일치가 여기로 모인다).
 *
 * 경로는 팀원 B의 3주차 명세 기준이다.
 */

export type ItemListParams = {
  state?: "open" | "closed" | "merged" | "all";
  assignee?: string;
  /** 쉼표로 구분된 라벨 목록 */
  labels?: string;
  page?: number;
  perPage?: number;
};

export type SyncResult = {
  /** ISO 8601 */
  syncedAt: string;
  updatedTaskCount: number;
};

function itemQuery(path: string, params: ItemListParams = {}) {
  return withQuery(path, {
    state: params.state,
    assignee: params.assignee,
    labels: params.labels,
    page: params.page,
    per_page: params.perPage,
  });
}

export const githubApi = {
  /** ① 연결 가능한 Repository 목록. 응답에 총 개수가 없어 다음 페이지 여부는 길이로 판단한다. */
  listRepos(projectId: string, params: { page?: number; perPage?: number } = {}) {
    return apiGet<Repository[]>(
      withQuery(`/api/projects/${projectId}/github/repos`, {
        page: params.page,
        per_page: params.perPage,
      })
    );
  },

  /** ② Repository 연결 */
  linkRepo(
    projectId: string,
    input: { githubRepoId: number; repositoryFullName: string }
  ) {
    return apiPost<RepoLink>(
      `/api/projects/${projectId}/github/repo-links`,
      input
    );
  },

  /** 현재 연결된 Repository. 명세에 없어 신설을 요청할 항목이다. */
  getRepoLink(projectId: string) {
    return apiGet<RepoLink | null>(
      `/api/projects/${projectId}/github/repo-links`
    );
  },

  unlinkRepo(projectId: string) {
    return apiDelete<null>(`/api/projects/${projectId}/github/repo-links`);
  },

  /** ③ Issue 목록 */
  listIssues(projectId: string, params?: ItemListParams) {
    return apiGet<GithubItem[]>(
      itemQuery(`/api/projects/${projectId}/github/issues`, params)
    );
  },

  /** ④ PR 목록. 명세상 state 기본값이 open이므로 전체가 필요하면 state: "all"을 넘긴다. */
  listPulls(projectId: string, params?: ItemListParams) {
    return apiGet<GithubItem[]>(
      itemQuery(`/api/projects/${projectId}/github/pulls`, params)
    );
  },

  /** ⑤ 동기화 실행 */
  sync(projectId: string) {
    return apiPost<SyncResult>(`/api/projects/${projectId}/syncs`);
  },

  /** ⑦ Task-Issue/PR 매핑 등록. 식별자는 Task id와 GitHub 항목 번호다(제목 문자열이 아니다). */
  linkTaskItem(
    taskId: string,
    input: { itemType: GithubItemType; githubItemNumber: number }
  ) {
    return apiPost<TaskGithubLink>(`/api/tasks/${taskId}/github-links`, input);
  },

  /** ⑧ Task에 매핑된 항목 목록 */
  listTaskLinks(taskId: string) {
    return apiGet<TaskGithubLink[]>(`/api/tasks/${taskId}/github-links`);
  },

  /** 프로젝트 전체 매핑. Task 수만큼 ⑧을 반복 호출하지 않기 위해 신설을 요청할 항목이다. */
  listProjectLinks(projectId: string) {
    return apiGet<TaskGithubLink[]>(`/api/projects/${projectId}/github-links`);
  },

  /** 매핑 해제. 명세에 없어 신설을 요청할 항목이다. */
  unlinkTaskItem(projectId: string, linkId: string) {
    return apiDelete<null>(
      `/api/projects/${projectId}/github-links/${linkId}`
    );
  },

  /**
   * Dashboard의 최근 활동. 요약 엔드포인트가 없어 Issue와 PR을 각각 받아 합친다.
   * 요약 API가 생기면 이 함수만 교체하면 된다.
   */
  async listRecentActivity(
    projectId: string,
    limit: number = DEFAULT_ACTIVITY_LIMIT
  ): Promise<GithubItem[]> {
    const [issues, pulls] = await Promise.all([
      this.listIssues(projectId, { state: "all", perPage: limit }),
      this.listPulls(projectId, { state: "all", perPage: limit }),
    ]);
    return mergeRecentActivity(issues, pulls, limit);
  },
};
