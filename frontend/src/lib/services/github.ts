import { apiDelete, apiGet, apiPatch, apiPost, apiPut, withQuery } from "@/lib/api";
import type {
  GithubItem,
  GithubItemState,
  AppliedRepositoryTaskDraft,
  GithubItemType,
  LinkSuggestion,
  Repository,
  RepositoryConnection,
  RepositoryDocumentList,
  RepositoryTaskDraft,
  RepositoryTaskDraftNode,
  TaskGithubLink,
} from "@/lib/domains/github";
import type { ProjectFields } from "@/lib/services/project";
import { mergeRecentActivity, DEFAULT_ACTIVITY_LIMIT } from "@/lib/github-activity";

/**
 * GitHub 연동 API 호출을 한곳에 모은다. 화면은 경로 문자열을 직접 쓰지 않는다.
 * Repository·Issue·PR은 팀원 B의 6주차, 매핑은 8주차 구현(docs/api/api-github.md) 기준이다.
 * 동기화는 아직 서버에 없어(팀원 B 9주차) 3주차 명세 기준 목업 경로로 남아 있다.
 *
 * 목록은 모두 GitHub API 첫 페이지(최대 100개)까지만 온다. 페이지 파라미터는 없다.
 */

export type SyncResult = {
  /** ISO 8601. 프로젝트 응답의 lastSyncedAt에도 같은 값이 저장된다. */
  syncedAt: string;
  updatedTaskCount: number;
  /** 이번 동기화로 새로 생긴 매핑 추천 수(11회차 팀원 A). 수락해야 매핑이 된다. */
  suggestedCount?: number;
};

type ServerGithubItem = Omit<GithubItem, "itemType">;

/** GET /tasks/:taskId/github-issues/draft 응답 */
export type IssueDraft = { title: string; body: string };

/** POST /tasks/:taskId/github-issues/ai-draft 응답(11회차 팀원 B). DB·GitHub에 아무것도 만들지 않는다. */
export type IssueAiDraft = IssueDraft & {
  source: { readmeIncluded: boolean; readmeTruncated: boolean };
};

/** POST /tasks/:taskId/github-issues 응답. link는 매핑 API와 같은 형식이다. */
export type CreatedIssue = { issue: ServerGithubItem; link: TaskGithubLink };

function withType(itemType: GithubItemType) {
  return (items: ServerGithubItem[]): GithubItem[] =>
    items.map((item) => ({ ...item, itemType }));
}

export const githubApi = {
  /**
   * 연결할 수 있는 Repository 목록(최근 갱신순). OWNER·ADMIN만 호출할 수 있다
   * (MEMBER는 403 PROJECT_ACCESS_DENIED). 저장소가 연결되지 않은 프로젝트에서도 호출할 수 있다.
   */
  listRepos(projectId: string) {
    return apiGet<Repository[]>(`/api/projects/${projectId}/github/repos`);
  },

  /**
   * 프로젝트 없이 내 Repository 목록(12회차 팀원 A, GET /github/repos). 새 프로젝트 만들기 1단계에서
   * 프로젝트를 만들기 전에 레포를 고르는 데 쓴다. 응답 형식은 listRepos와 같다.
   */
  listMyRepos() {
    return apiGet<Repository[]>("/api/github/repos");
  },

  /**
   * Repository 연결. 서버가 요청자의 GitHub 토큰으로 존재·읽기 권한을 확인한 뒤 저장한다.
   * 이미 다른 저장소가 연결되어 있으면 교체된다(해제 후 재연결할 필요 없음).
   */
  connectRepository(projectId: string, repositoryFullName: string) {
    return apiPut<RepositoryConnection>(`/api/projects/${projectId}/github/repository`, {
      repositoryFullName,
    });
  },

  /** 연결 해제는 별도 API 없이 프로젝트 수정으로 null을 보낸다(팀원 B·A 합의). */
  disconnectRepository(projectId: string) {
    return apiPatch<ProjectFields>(`/api/projects/${projectId}`, {
      repositoryFullName: null,
    });
  },

  /**
   * Issue 목록(PR 제외, 최근 생성순). state를 생략하면 OPEN·CLOSED 전체.
   * 저장소가 연결되지 않은 프로젝트는 404 NOT_FOUND이므로, 화면은 호출 전에
   * 프로젝트의 repositoryFullName으로 연결 여부를 먼저 확인한다.
   */
  async listIssues(projectId: string, state?: Exclude<GithubItemState, "MERGED">) {
    const items = await apiGet<ServerGithubItem[]>(
      withQuery(`/api/projects/${projectId}/github/issues`, { state })
    );
    return withType("issue")(items);
  },

  /** PR 목록(최근 생성순). state를 생략하면 OPEN·CLOSED·MERGED 전체. */
  async listPulls(projectId: string, state?: GithubItemState) {
    const items = await apiGet<ServerGithubItem[]>(
      withQuery(`/api/projects/${projectId}/github/pulls`, { state })
    );
    return withType("pr")(items);
  },

  /**
   * 동기화 실행(팀원 A 9회차). 요청 한 번 안에 끝나는 동기 응답이다.
   * 같은 프로젝트의 동기화가 이미 돌고 있으면 409 SYNC_IN_PROGRESS.
   */
  sync(projectId: string) {
    return apiPost<SyncResult>(`/api/projects/${projectId}/syncs`);
  },

  /**
   * Task-Issue/PR 매핑 등록. 서버가 GitHub에서 번호·유형·소속 저장소를 확인한다
   * (없으면 404 GITHUB_ITEM_NOT_FOUND). 같은 Issue/PR이 이미 다른 Task에 매핑되어 있으면
   * 409 LINK_ALREADY_EXISTS이므로, 다른 Task로 옮길 때는 먼저 해제한다.
   */
  linkTaskItem(
    taskId: string,
    input: { itemType: GithubItemType; githubItemNumber: number }
  ) {
    return apiPost<TaskGithubLink>(`/api/tasks/${taskId}/github-links`, input);
  },

  /**
   * 프로젝트 전체 매핑(등록한 순서). DB만 읽어 GitHub를 호출하지 않는다.
   * 삭제된 Task의 매핑은 taskId: null로 함께 온다.
   */
  listProjectLinks(projectId: string) {
    return apiGet<TaskGithubLink[]>(`/api/projects/${projectId}/github-links`);
  },

  /**
   * Task로 만들 Issue의 기본 초안(팀원 A 10회차). GitHub을 호출하지 않는다.
   * AI 본문 생성(팀원 B)이 생기면 화면은 그 결과를, 실패하면 이 초안을 쓴다.
   */
  getIssueDraft(taskId: string) {
    return apiGet<IssueDraft>(`/api/tasks/${taskId}/github-issues/draft`);
  },

  /**
   * AI가 Task 내용(상·하위 Task, 프로젝트 설명, README)으로 Issue 제목·본문을 쓴다(팀원 B 11회차).
   * AI 호출 한도를 AI Task 생성과 함께 쓰므로(429 AI_RATE_LIMIT_EXCEEDED) 사용자가 누를 때만 부른다.
   */
  getIssueAiDraft(taskId: string) {
    return apiPost<IssueAiDraft>(`/api/tasks/${taskId}/github-issues/ai-draft`);
  },

  /**
   * 연결 저장소에 Issue를 만들고 그 Task에 OPEN으로 매핑한다. 생략한 제목·본문은 초안으로 채운다.
   * 서버는 같은 Task로 Issue를 또 만드는 것을 막지 않으므로 중복 확인은 화면이 한다.
   */
  createIssueFromTask(taskId: string, input: Partial<IssueDraft>) {
    return apiPost<CreatedIssue>(`/api/tasks/${taskId}/github-issues`, input);
  },

  /**
   * 저장소 기반 Task Tree 초안(팀원 B 10주차, **협의 전 초안** — docs/api/api-github.md).
   * README와 열린 Issue를 AI가 읽어 초안을 준다. DB에 저장하지 않지만 AI 호출 횟수를 하나 쓴다
   * (AI Task 생성과 같은 한도). README도 열린 Issue도 없으면 400 VALIDATION_ERROR.
   */
  createRepositoryTaskDraft(projectId: string, documentPaths: string[] = []) {
    // 문서를 고르지 않으면 본문 없이 보낸다(서버는 문서 기능 이전과 완전히 같게 처리).
    return apiPost<RepositoryTaskDraft>(
      `/api/projects/${projectId}/repository-task-drafts`,
      documentPaths.length > 0 ? { documentPaths } : undefined
    );
  },

  /**
   * 초안에 함께 넘길 수 있는 .md·.txt 문서 목록(팀원 B 11회차, 협의 전 초안). AI 호출 횟수를 쓰지 않지만
   * GitHub를 부르므로 사용자가 문서 고르기를 펼칠 때만 부른다. 최대 200개, README 파일은 빠진다.
   */
  listRepositoryDocuments(projectId: string) {
    return apiGet<RepositoryDocumentList>(
      `/api/projects/${projectId}/repository-task-drafts/documents`
    );
  },

  /**
   * 사용자가 고친 초안을 Task 트리와 Issue 매핑으로 한 번에 저장한다(협의 전 초안, 201).
   * Task가 있는 프로젝트는 409 TASK_TREE_NOT_EMPTY(재전송도 같음), 연결 저장소가 바뀌었으면
   * 409 REPOSITORY_MISMATCH. 하나라도 실패하면 아무것도 저장되지 않는다.
   */
  applyRepositoryTaskDraft(
    projectId: string,
    input: { repositoryFullName: string; tasks: RepositoryTaskDraftNode[] }
  ) {
    return apiPost<AppliedRepositoryTaskDraft>(
      `/api/projects/${projectId}/repository-task-drafts/apply`,
      input
    );
  },

  /**
   * 매핑 자동 추천 목록(D 제안 계약을 A가 11회차에 그대로 구현, docs/api/api-github.md "매핑 추천 조회·수락·무시").
   * 추천은 동기화가 만든다. 이 API가 아직 배포되지 않은 서버(404)에서는 화면이 카드를 숨긴다.
   */
  listLinkSuggestions(projectId: string) {
    return apiGet<LinkSuggestion[]>(`/api/projects/${projectId}/link-suggestions`);
  },

  /** 추천 수락: 매핑을 만든다. 그 사이 같은 PR이 매핑됐으면 409 LINK_ALREADY_EXISTS. */
  acceptLinkSuggestion(projectId: string, suggestionId: string) {
    return apiPost<TaskGithubLink>(
      `/api/projects/${projectId}/link-suggestions/${suggestionId}/accept`
    );
  },

  /** 추천 무시: 같은 PR은 이후 동기화가 다시 추천하지 않는다. */
  dismissLinkSuggestion(projectId: string, suggestionId: string) {
    return apiPost<null>(`/api/projects/${projectId}/link-suggestions/${suggestionId}/dismiss`);
  },

  /** 매핑 해제. GitHub의 Issue/PR은 바뀌지 않는다. 이미 해제됐으면 404 LINK_NOT_FOUND. */
  unlinkTaskItem(projectId: string, linkId: string) {
    return apiDelete<null>(`/api/projects/${projectId}/github-links/${linkId}`);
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
      this.listIssues(projectId),
      this.listPulls(projectId),
    ]);
    return mergeRecentActivity(issues, pulls, limit);
  },
};
