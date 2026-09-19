export type GithubActivity = {
  id: string;
  title: string;
  type: "issue" | "pr";
  status: "open" | "closed" | "merged";
  timestamp: string;
};

export type Repository = {
  id: string;
  name: string;
  description: string;
  language: string;
  stars: number;
  updatedAt: string;
};

export type IssueOrPr = {
  id: string;
  number: number;
  title: string;
  type: "issue" | "pr";
  status: "open" | "closed" | "merged";
  assignee: string;
  labels: string[];
  createdAt: string;
  mappedTask?: string;
};

/** MSW 전환 시: GET /api/projects/:id/github/activity 핸들러의 응답으로 옮긴다. */
export const mockGithubActivity: GithubActivity[] = [
  { id: "a1", title: "feat: GitHub OAuth 로그인 구현", type: "pr", status: "merged", timestamp: "2시간 전" },
  { id: "a2", title: "Task Tree 드래그 앤 드롭 버그", type: "issue", status: "open", timestamp: "5시간 전" },
  { id: "a3", title: "fix: 진행률 계산 로직 수정", type: "pr", status: "open", timestamp: "1일 전" },
  { id: "a4", title: "Dashboard 반응형 레이아웃 개선", type: "issue", status: "closed", timestamp: "2일 전" },
];

/** MSW 전환 시: GET /api/github/repositories 핸들러의 응답으로 옮긴다. */
export const mockRepositories: Repository[] = [
  { id: "r1", name: "creative-semester26/front", description: "GitVide 프론트엔드", language: "TypeScript", stars: 4, updatedAt: "1시간 전" },
  { id: "r2", name: "creative-semester26/backend", description: "GitVide 백엔드 API", language: "Kotlin", stars: 3, updatedAt: "3시간 전" },
  { id: "r3", name: "creative-semester26/infra", description: "배포 및 인프라 설정", language: "HCL", stars: 1, updatedAt: "2일 전" },
];

/** MSW 전환 시: GET /api/projects/:id/github/issues 핸들러의 응답으로 옮긴다. */
export const mockIssuesAndPrs: IssueOrPr[] = [
  { id: "i1", number: 12, title: "GitHub OAuth 로그인 구현", type: "pr", status: "merged", assignee: "김도현", labels: ["backend", "auth"], createdAt: "2026-08-20", mappedTask: "GitHub OAuth 로그인 구현" },
  { id: "i2", number: 21, title: "Repository 목록 조회 API 추가", type: "pr", status: "merged", assignee: "이서연", labels: ["backend"], createdAt: "2026-08-25", mappedTask: "Repository 목록 조회 API" },
  { id: "i3", number: 24, title: "LLM API 연동 시 타임아웃 발생", type: "issue", status: "open", assignee: "이서연", labels: ["bug", "ai"], createdAt: "2026-09-01" },
  { id: "i4", number: 30, title: "Task Tree 컴포넌트 초기 구현", type: "pr", status: "merged", assignee: "박지민", labels: ["frontend"], createdAt: "2026-09-03", mappedTask: "Task Tree UI 렌더링" },
  { id: "i5", number: 33, title: "진행률 차트 색상 접근성 개선", type: "issue", status: "open", assignee: "박지민", labels: ["frontend", "a11y"], createdAt: "2026-09-05" },
  { id: "i6", number: 35, title: "모바일 반응형 레이아웃 대응", type: "issue", status: "closed", assignee: "최유진", labels: ["frontend"], createdAt: "2026-09-07" },
];
