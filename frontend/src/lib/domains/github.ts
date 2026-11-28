/**
 * GitHub 연동 도메인 타입. 팀원 B의 6주차 구현(docs/api/api-github.md, PR #5·#7)을 따른다.
 * - Repository: GET /projects/:projectId/github/repos
 * - RepositoryConnection: PUT /projects/:projectId/github/repository
 * - GithubItem: GET .../github/issues, GET .../github/pulls
 *
 * 3주차 명세를 기준으로 만들었던 타입과 달라진 점(6주차 대조, docs/api/api-requirements-frontend.md 10절):
 * - state는 대문자(OPEN·CLOSED·MERGED)다.
 * - 담당자는 이름 문자열 하나가 아니라 GitHub 계정 배열(assignees)이고, 프로젝트 멤버면 userId가 붙는다.
 * - labels·createdAt·updatedAt이 없다. 그래서 Dashboard 최근 활동은 시각 대신 번호로 정렬한다.
 * - 연결 상태는 별도 API 없이 프로젝트 응답의 repositoryFullName으로 판단한다.
 */

export type GithubItemType = "issue" | "pr";
export type GithubItemState = "OPEN" | "CLOSED" | "MERGED";

export const GITHUB_ITEM_STATE_LABEL: Record<GithubItemState, string> = {
  OPEN: "open",
  CLOSED: "closed",
  MERGED: "merged",
};

/** 저장소 소유자 등 GitHub 계정 공개 정보. */
export type GithubAccount = {
  githubId: string;
  githubLogin: string;
  profileUrl: string | null;
};

/**
 * Issue/PR 담당자. 같은 GitHub 계정으로 가입한 사용자가 이 프로젝트의 소유자·멤버면
 * userId에 그 사용자의 id(Task 담당자 assignee.id, 멤버 user.id와 같은 값)가 들어온다.
 */
export type GithubAssignee = GithubAccount & { userId: string | null };

export type Repository = {
  /** GitHub repository id. 숫자가 아니라 문자열로 온다. */
  githubId: string;
  name: string;
  /** "owner/repo". 연결 요청의 repositoryFullName에 그대로 쓴다. */
  fullName: string;
  private: boolean;
  htmlUrl: string;
  owner: GithubAccount;
  /** 요청자 본인의 GitHub 권한. pull이 false면 연결할 수 없다. */
  permissions: { admin: boolean; push: boolean; pull: boolean };
};

/** PUT .../github/repository 응답. repositoryFullName은 GitHub의 정식 이름이라 입력과 다를 수 있다. */
export type RepositoryConnection = {
  projectId: string;
  repositoryFullName: string;
  repository: Repository;
};

/**
 * Issue와 PR 공통 형태. 서버 응답에는 itemType이 없고 엔드포인트로 구분하므로,
 * 서비스 계층(githubApi)이 붙여 화면이 두 목록을 합쳐 쓸 수 있게 한다.
 */
export type GithubItem = {
  number: number;
  title: string;
  itemType: GithubItemType;
  state: GithubItemState;
  htmlUrl: string;
  assignees: GithubAssignee[];
};

/**
 * Task ↔ Issue/PR 매핑. Task 1건에 여러 건이 붙을 수 있다(1:N).
 * 팀원 B의 8주차 구현(docs/api/api-github.md "Task – Issue/PR 매핑") 기준이다.
 * 같은 Issue/PR은 프로젝트 안에서 Task 하나에만 매핑된다(중복은 409 LINK_ALREADY_EXISTS).
 */
export type TaskGithubLink = {
  id: string;
  projectId: string;
  /** Task가 삭제되면 null. 매핑은 지워지지 않고 프로젝트 단위 매핑으로 남는다. */
  taskId: string | null;
  itemType: GithubItemType;
  githubItemNumber: number;
  /** 매핑 등록·동기화 시점에 GitHub에서 확인한 상태 */
  githubState: GithubItemState;
  /** ISO 8601. 매핑 API 이전에 저장된 매핑은 null일 수 있다. */
  lastSyncedAt: string | null;
};

/**
 * 매핑 자동 추천 한 건(팀원 D 제안 계약을 팀원 A가 11회차에 구현 — docs/handoff/2026-11-link-suggestions-proposal.md, docs/api/api-github.md).
 * PR 본문 `Task: <id>`·브랜치 `task/<id>-…`로 찾은 PR을 바로 매핑하지 않고 팀원이 확인하게 한다.
 */
export type LinkSuggestion = {
  id: string;
  itemType: "pr";
  githubItemNumber: number;
  title: string;
  htmlUrl: string;
  /** PR 작성자 GitHub 로그인. 탈퇴한 계정이면 null(A 11회차 서버) */
  author: string | null;
  /** GitHub author_association 그대로, 알 수 없으면 null. OWNER·MEMBER·COLLABORATOR가 아니면 외부 기여자로 본다. */
  authorAssociation: string | null;
  /** 포크 저장소에서 연 PR인지 */
  headRepoIsFork: boolean;
  branch: string;
  githubState: GithubItemState;
  taskId: string;
  taskTitle: string;
  /** BODY: PR 본문 표기, BRANCH: 브랜치 이름, CONTENT: 표기 없는 열린 PR의 제목·본문이 Task 제목과 비슷함(12회차 B) */
  reason: "BODY" | "BRANCH" | "CONTENT";
  /** CONTENT 추천의 근거 낱말(Task 제목에 쓰인 모양). 다른 추천은 빈 배열. 12회차 이전 서버는 보내지 않는다 */
  matchedTerms?: string[];
};

/** 팀 안쪽 작성자로 보는 author_association 값 */
export const TRUSTED_AUTHOR_ASSOCIATIONS = ["OWNER", "MEMBER", "COLLABORATOR"];

/** 목록 화면에서 Issue/PR 한 건을 식별하는 key. */
export function githubItemKey(item: {
  itemType: GithubItemType;
  number: number;
}): string {
  return `${item.itemType}-${item.number}`;
}

/** 저장소 이름 비교. GitHub 저장소 이름은 대소문자를 구분하지 않는다. */
export function isSameRepository(a: string | null | undefined, b: string | null | undefined) {
  return !!a && !!b && a.toLowerCase() === b.toLowerCase();
}

const ORG: GithubAccount = {
  githubId: "7890",
  githubLogin: "creative-semester26",
  profileUrl: null,
};

function mockRepository(
  githubId: string,
  name: string,
  isPrivate: boolean,
  pull = true
): Repository {
  return {
    githubId,
    name,
    fullName: `${ORG.githubLogin}/${name}`,
    private: isPrivate,
    htmlUrl: `https://github.com/${ORG.githubLogin}/${name}`,
    owner: ORG,
    permissions: { admin: false, push: pull, pull },
  };
}

/** 목업 응답: GET /projects/:id/github/repos (최근 갱신순) */
export const mockRepositories: Repository[] = [
  mockRepository("918233401", "front", false),
  mockRepository("918233402", "backend", false),
  mockRepository("918233403", "infra", true),
];

/** 목업 담당자. githubId는 목업 멤버(src/lib/domains/member.ts)의 GitHub 계정과 같다. */
function assignee(githubId: string, githubLogin: string): GithubAccount {
  return { githubId, githubLogin, profileUrl: null };
}

const DOHYUN = assignee("1001", "dohyun-kim");
const SEOYEON = assignee("1002", "seoyeon-lee");
const JIMIN = assignee("1003", "jimin-park");
const YUJIN = assignee("1004", "yujin-choi");
/** 프로젝트 멤버가 아닌 외부 기여자. 응답의 userId가 null이 된다. */
const OUTSIDER = assignee("2001", "outside-contributor");

/**
 * 목업 Issue/PR 원본. 서버처럼 담당자의 userId는 조회 시점에 멤버 목록으로 붙인다
 * (src/mocks/db.ts). GitHub에서 Issue와 PR은 번호를 함께 쓰므로 번호가 겹치지 않는다.
 */
export type MockGithubItem = Omit<GithubItem, "itemType" | "assignees" | "htmlUrl"> & {
  assignees: GithubAccount[];
};

/** 목업 응답: GET /projects/:id/github/issues (PR 제외, 최근 생성순) */
export const mockIssues: MockGithubItem[] = [
  { number: 35, title: "모바일 반응형 레이아웃 대응", state: "CLOSED", assignees: [YUJIN] },
  { number: 33, title: "진행률 차트 색상 접근성 개선", state: "OPEN", assignees: [JIMIN] },
  { number: 24, title: "LLM API 연동 시 타임아웃 발생", state: "OPEN", assignees: [SEOYEON, OUTSIDER] },
];

/** 목업 응답: GET /projects/:id/github/pulls (최근 생성순) */
export const mockPulls: MockGithubItem[] = [
  { number: 30, title: "Task Tree 컴포넌트 초기 구현", state: "OPEN", assignees: [JIMIN] },
  { number: 27, title: "README 오타 수정", state: "CLOSED", assignees: [] },
  { number: 21, title: "Repository 목록 조회 API 추가", state: "MERGED", assignees: [SEOYEON] },
  { number: 12, title: "GitHub OAuth 로그인 구현", state: "MERGED", assignees: [DOHYUN] },
];

/** 목업 응답: GET /projects/1/github-links (등록한 순서) */
export const mockTaskGithubLinks: TaskGithubLink[] = [
  {
    id: "gl1",
    projectId: "1",
    taskId: "t1-1",
    itemType: "pr",
    githubItemNumber: 12,
    githubState: "MERGED",
    lastSyncedAt: "2026-09-21T07:05:00Z",
  },
  {
    id: "gl2",
    projectId: "1",
    taskId: "t2-1",
    itemType: "pr",
    githubItemNumber: 21,
    githubState: "MERGED",
    lastSyncedAt: "2026-09-21T07:05:00Z",
  },
  {
    id: "gl3",
    projectId: "1",
    taskId: "t3-1",
    itemType: "pr",
    githubItemNumber: 30,
    githubState: "OPEN",
    lastSyncedAt: "2026-09-21T07:05:00Z",
  },
];

/**
 * 저장소 기반 Task Tree 초안(팀원 B 10주차, docs/api/api-github.md "저장소 기반 Task Tree 초안").
 * **협의 전 초안** 계약이라 바뀔 수 있다. id·상태·담당자가 없는 재귀 트리다.
 */
export type RepositoryTaskDraftNode = {
  title: string;
  /** 이 Task에 연결할 열린 Issue 번호. 트리 전체에서 한 Issue는 한 Task에만 나온다 */
  issueNumbers: number[];
  children: RepositoryTaskDraftNode[];
};

/** 초안을 만들 때 AI에 넘긴 열린 Issue. mapped: false면 어떤 Task에도 연결되지 않았다 */
export type RepositoryDraftIssue = {
  number: number;
  title: string;
  htmlUrl: string;
  labels: string[];
  mapped: boolean;
};

/** POST /projects/:projectId/repository-task-drafts 응답 (DB에 저장하지 않음) */
/** 저장소 문서 목록(팀원 B 11회차, 협의 전 초안). 초안에 함께 넘길 .md·.txt 후보 */
export type RepositoryDocument = { path: string; size: number };
export type RepositoryDocumentList = {
  files: RepositoryDocument[];
  /** GitHub가 트리를 잘라 보냈으면 true. 목록에 없는 문서가 있을 수 있다 */
  truncated: boolean;
  /** 조건에 맞지만 200개를 넘어 뺀 문서 수 */
  omittedFileCount: number;
};
/** 초안에 실제로 넣은 문서. truncated면 앞부분만 넣었다 */
export type DraftDocument = { path: string; htmlUrl: string | null; truncated: boolean };
/** 넣지 못한 문서. reason: NOT_FOUND·NOT_FILE·TOO_LARGE·NOT_TEXT·EMPTY·DUPLICATE_README 등 */
export type SkippedDraftDocument = { path: string; reason: string };

export type RepositoryTaskDraft = {
  repositoryFullName: string;
  /** htmlUrl은 GitHub가 주지 않으면 null(서버 계약) */
  readme: { path: string; htmlUrl: string | null } | null;
  tasks: RepositoryTaskDraftNode[];
  issues: RepositoryDraftIssue[];
  source: {
    readmeIncluded: boolean;
    readmeTruncated: boolean;
    issueCount: number;
    /** 50개를 넘어 AI에 넘기지 않은 Issue 수(issues에도 없음) */
    omittedIssueCount: number;
    truncatedIssueBodyCount: number;
  };
  adjustments: {
    invalidIssueNumbers: number[];
    duplicateIssueNumbers: number[];
    emptyTitleCount: number;
    truncatedTitleCount: number;
    depthLimitedCount: number;
    droppedTaskCount: number;
  };
  /** documentPaths를 보냈을 때만 skippedDocuments와 함께 붙는다 */
  documents?: DraftDocument[];
  skippedDocuments?: SkippedDraftDocument[];
};

/** 저장 응답의 트리. 요청과 같은 모양에 생성된 Task id가 붙는다 */
export type AppliedDraftNode = {
  id: string;
  title: string;
  issueNumbers: number[];
  children: AppliedDraftNode[];
};

/** POST /projects/:projectId/repository-task-drafts/apply 응답 (201) */
export type AppliedRepositoryTaskDraft = {
  createdTaskCount: number;
  createdLinkCount: number;
  tasks: AppliedDraftNode[];
};

/** 목업: 저장소만 연결되고 Task가 없는 프로젝트 4의 열린 Issue(최근 생성순) */
export const mockDocsSiteIssues: MockGithubItem[] = [
  { number: 9, title: "다크 모드 코드 블록 색 대비", state: "OPEN", assignees: [] },
  { number: 8, title: "GitHub Actions로 배포 자동화", state: "OPEN", assignees: [] },
  { number: 5, title: "문서 검색 기능 추가", state: "OPEN", assignees: [] },
  { number: 3, title: "사이드바 문서 구조 개편", state: "OPEN", assignees: [] },
];

/** 목업: 프로젝트 4 README·Issue로 AI가 만들었다고 가정한 고정 초안. #9는 어디에도 연결하지 않는다 */
export const mockRepositoryTaskDraftTree: RepositoryTaskDraftNode[] = [
  {
    title: "문서 구조 정리",
    issueNumbers: [3],
    children: [
      { title: "검색 기능", issueNumbers: [5], children: [] },
      { title: "용어집 페이지", issueNumbers: [], children: [] },
    ],
  },
  {
    title: "배포 자동화",
    issueNumbers: [8],
    children: [{ title: "미리보기 배포", issueNumbers: [], children: [] }],
  },
];
