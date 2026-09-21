/**
 * GitHub 연동 도메인 타입. 필드 이름과 형태는 팀원 B가 3주차에 확정한 API 명세를 따른다.
 * - Repository: GET /api/projects/{id}/github/repos
 * - GithubItem: GET .../github/issues, GET .../github/pulls
 * - TaskGithubLink: POST·GET /api/tasks/{taskId}/github-links
 *
 * 시각은 전부 ISO 8601 문자열이다("2시간 전" 같은 표시 문자열을 서버에서 받으면
 * 시간이 지나도 갱신되지 않으므로 — docs/api-requirements-frontend.md 3 참고).
 * 화면 표시는 formatRelativeTime()이 담당한다.
 */

export type GithubItemType = "issue" | "pr";
export type GithubState = "open" | "closed" | "merged";

export type Repository = {
  /** GitHub repository id. B 명세 기준 숫자값이다. */
  id: number;
  /** "owner/repo" 형태. B 명세의 fullName. */
  fullName: string;
  private: boolean;
  // --- 아래는 B의 명세에 포함되지 않은 화면 표시용 필드다. [확정 필요]
  // 목록에서 어떤 레포인지 구분하려면 설명·언어 정도는 필요하므로 제공을 요청할 예정.
  description?: string;
  language?: string;
  stars?: number;
  /** ISO 8601 */
  updatedAt?: string;
};

/** 프로젝트에 연결된 Repository. POST .../github/repo-links의 결과. */
export type RepoLink = {
  projectId: string;
  githubRepoId: number;
  repositoryFullName: string;
  /** ISO 8601 */
  linkedAt: string;
};

/** Issue와 PR 공통 형태. 목록 응답에서 PR은 /pulls로 분리되어 내려온다. */
export type GithubItem = {
  number: number;
  title: string;
  itemType: GithubItemType;
  state: GithubState;
  assignee: string;
  labels: string[];
  /** ISO 8601 */
  createdAt: string;
  /** ISO 8601 */
  updatedAt: string;
  /** PR이 병합된 경우에만. ISO 8601 */
  mergedAt?: string;
};

/** Task ↔ Issue/PR 매핑. Task 1건에 여러 건이 붙을 수 있다(1:N). */
export type TaskGithubLink = {
  id: string;
  taskId: string;
  itemType: GithubItemType;
  githubItemNumber: number;
  githubState: GithubState;
  /** ISO 8601 */
  lastSyncedAt: string;
};

/** 목록 화면에서 Issue/PR 한 건을 식별하는 key. 번호는 issue와 pr에서 겹칠 수 있다. */
export function githubItemKey(item: {
  itemType: GithubItemType;
  number: number;
}): string {
  return `${item.itemType}-${item.number}`;
}

/** 목업 응답: GET /api/projects/{id}/github/repos */
export const mockRepositories: Repository[] = [
  {
    id: 918_233_401,
    fullName: "creative-semester26/front",
    private: false,
    description: "GitVide 프론트엔드",
    language: "TypeScript",
    stars: 4,
    updatedAt: "2026-09-21T08:40:00Z",
  },
  {
    id: 918_233_402,
    fullName: "creative-semester26/backend",
    private: false,
    description: "GitVide 백엔드 API",
    language: "TypeScript",
    stars: 3,
    updatedAt: "2026-09-21T06:10:00Z",
  },
  {
    id: 918_233_403,
    fullName: "creative-semester26/infra",
    private: true,
    description: "배포 및 인프라 설정",
    language: "HCL",
    stars: 1,
    updatedAt: "2026-09-19T09:00:00Z",
  },
];

/** 목업 응답: GET /api/projects/{id}/github/issues (pull_request 필드가 없는 항목만) */
export const mockIssues: GithubItem[] = [
  {
    number: 24,
    title: "LLM API 연동 시 타임아웃 발생",
    itemType: "issue",
    state: "open",
    assignee: "이서연",
    labels: ["bug", "ai"],
    createdAt: "2026-09-01T02:00:00Z",
    updatedAt: "2026-09-21T04:30:00Z",
  },
  {
    number: 33,
    title: "진행률 차트 색상 접근성 개선",
    itemType: "issue",
    state: "open",
    assignee: "박지민",
    labels: ["frontend", "a11y"],
    createdAt: "2026-09-05T05:20:00Z",
    updatedAt: "2026-09-20T23:10:00Z",
  },
  {
    number: 35,
    title: "모바일 반응형 레이아웃 대응",
    itemType: "issue",
    state: "closed",
    assignee: "최유진",
    labels: ["frontend"],
    createdAt: "2026-09-07T01:00:00Z",
    updatedAt: "2026-09-19T10:00:00Z",
  },
];

/** 목업 응답: GET /api/projects/{id}/github/pulls */
export const mockPulls: GithubItem[] = [
  {
    number: 12,
    title: "GitHub OAuth 로그인 구현",
    itemType: "pr",
    state: "merged",
    assignee: "김도현",
    labels: ["backend", "auth"],
    createdAt: "2026-08-20T03:00:00Z",
    updatedAt: "2026-09-21T07:00:00Z",
    mergedAt: "2026-09-21T07:00:00Z",
  },
  {
    number: 21,
    title: "Repository 목록 조회 API 추가",
    itemType: "pr",
    state: "merged",
    assignee: "이서연",
    labels: ["backend"],
    createdAt: "2026-08-25T06:00:00Z",
    updatedAt: "2026-09-20T08:00:00Z",
    mergedAt: "2026-09-20T08:00:00Z",
  },
  {
    number: 30,
    title: "Task Tree 컴포넌트 초기 구현",
    itemType: "pr",
    state: "open",
    assignee: "박지민",
    labels: ["frontend"],
    createdAt: "2026-09-03T04:00:00Z",
    updatedAt: "2026-09-21T01:20:00Z",
  },
];

/** 목업 응답: GET /api/projects/{id}/github-links (프로젝트 전체 매핑) */
export const mockTaskGithubLinks: TaskGithubLink[] = [
  {
    id: "gl1",
    taskId: "t1-1",
    itemType: "pr",
    githubItemNumber: 12,
    githubState: "merged",
    lastSyncedAt: "2026-09-21T07:05:00Z",
  },
  {
    id: "gl2",
    taskId: "t2-1",
    itemType: "pr",
    githubItemNumber: 21,
    githubState: "merged",
    lastSyncedAt: "2026-09-21T07:05:00Z",
  },
  {
    id: "gl3",
    taskId: "t3-1",
    itemType: "pr",
    githubItemNumber: 30,
    githubState: "open",
    lastSyncedAt: "2026-09-21T07:05:00Z",
  },
];
