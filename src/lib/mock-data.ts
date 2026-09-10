export type TaskStatus = "미시작" | "진행 중" | "완료";

export type Task = {
  id: string;
  title: string;
  status: TaskStatus;
  assignee: string;
  linkedIssue?: string;
  children?: Task[];
};

export type Member = {
  id: string;
  name: string;
  role: string;
  avatarFallback: string;
  assignedCount: number;
  completionRate: number;
};

export type FeatureProgress = {
  id: string;
  label: string;
  percentage: number;
};

export type GithubActivity = {
  id: string;
  title: string;
  type: "issue" | "pr";
  status: "open" | "closed" | "merged";
  timestamp: string;
};

export type Project = {
  id: string;
  name: string;
  description: string;
  memberCount: number;
  progress: number;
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

export const mockProjects: Project[] = [
  {
    id: "1",
    name: "AI Task Dashboard",
    description: "GitHub 연동 AI Task 분해 + 진행도 자동화 대시보드",
    memberCount: 4,
    progress: 62,
  },
  {
    id: "2",
    name: "동아리 웹사이트 리뉴얼",
    description: "기존 정적 사이트를 Next.js 기반으로 마이그레이션",
    memberCount: 3,
    progress: 28,
  },
  {
    id: "3",
    name: "사이드 프로젝트 - 가계부 앱",
    description: "개인 지출 관리 및 통계 시각화 서비스",
    memberCount: 2,
    progress: 91,
  },
];

export const mockMembers: Member[] = [
  { id: "m1", name: "김도현", role: "Backend", avatarFallback: "김", assignedCount: 8, completionRate: 75 },
  { id: "m2", name: "이서연", role: "Backend", avatarFallback: "이", assignedCount: 6, completionRate: 50 },
  { id: "m3", name: "박지민", role: "Frontend", avatarFallback: "박", assignedCount: 9, completionRate: 88 },
  { id: "m4", name: "최유진", role: "Frontend", avatarFallback: "최", assignedCount: 5, completionRate: 40 },
];

export const mockFeatureProgress: FeatureProgress[] = [
  { id: "f1", label: "회원 인증 및 로그인", percentage: 100 },
  { id: "f2", label: "AI 기능 분해 모듈", percentage: 80 },
  { id: "f3", label: "Task Tree 관리", percentage: 65 },
  { id: "f4", label: "GitHub 연동", percentage: 55 },
  { id: "f5", label: "Dashboard 시각화", percentage: 30 },
];

export const mockGithubActivity: GithubActivity[] = [
  { id: "a1", title: "feat: GitHub OAuth 로그인 구현", type: "pr", status: "merged", timestamp: "2시간 전" },
  { id: "a2", title: "Task Tree 드래그 앤 드롭 버그", type: "issue", status: "open", timestamp: "5시간 전" },
  { id: "a3", title: "fix: 진행률 계산 로직 수정", type: "pr", status: "open", timestamp: "1일 전" },
  { id: "a4", title: "Dashboard 반응형 레이아웃 개선", type: "issue", status: "closed", timestamp: "2일 전" },
];

export const mockTaskTree: Task[] = [
  {
    id: "t1",
    title: "회원 인증 및 프로젝트 관리",
    status: "완료",
    assignee: "김도현",
    children: [
      { id: "t1-1", title: "GitHub OAuth 로그인 구현", status: "완료", assignee: "김도현", linkedIssue: "#12" },
      { id: "t1-2", title: "JWT 토큰 발급/갱신 처리", status: "완료", assignee: "김도현", linkedIssue: "#15" },
    ],
  },
  {
    id: "t2",
    title: "GitHub 연동 및 AI 기능 분해",
    status: "진행 중",
    assignee: "이서연",
    children: [
      { id: "t2-1", title: "Repository 목록 조회 API", status: "완료", assignee: "이서연", linkedIssue: "#21" },
      { id: "t2-2", title: "LLM API 연동 모듈 구현", status: "진행 중", assignee: "이서연", linkedIssue: "#24" },
      { id: "t2-3", title: "Issue/PR 상태 기반 진행률 계산", status: "미시작", assignee: "이서연" },
    ],
  },
  {
    id: "t3",
    title: "Dashboard 및 핵심 화면",
    status: "진행 중",
    assignee: "박지민",
    children: [
      { id: "t3-1", title: "Task Tree UI 렌더링", status: "완료", assignee: "박지민", linkedIssue: "#30" },
      { id: "t3-2", title: "진행률 차트 컴포넌트", status: "진행 중", assignee: "박지민" },
    ],
  },
  {
    id: "t4",
    title: "UI/UX 및 GitHub 연동 화면",
    status: "미시작",
    assignee: "최유진",
    children: [
      { id: "t4-1", title: "반응형 레이아웃 구현", status: "미시작", assignee: "최유진" },
      { id: "t4-2", title: "Issue/PR 매핑 UI", status: "미시작", assignee: "최유진" },
    ],
  },
];

export const mockRepositories: Repository[] = [
  { id: "r1", name: "creative-semester26/front", description: "AI Task Dashboard 프론트엔드", language: "TypeScript", stars: 4, updatedAt: "1시간 전" },
  { id: "r2", name: "creative-semester26/backend", description: "AI Task Dashboard 백엔드 API", language: "Kotlin", stars: 3, updatedAt: "3시간 전" },
  { id: "r3", name: "creative-semester26/infra", description: "배포 및 인프라 설정", language: "HCL", stars: 1, updatedAt: "2일 전" },
];

export const mockIssuesAndPrs: IssueOrPr[] = [
  { id: "i1", number: 12, title: "GitHub OAuth 로그인 구현", type: "pr", status: "merged", assignee: "김도현", labels: ["backend", "auth"], createdAt: "2026-08-20", mappedTask: "GitHub OAuth 로그인 구현" },
  { id: "i2", number: 21, title: "Repository 목록 조회 API 추가", type: "pr", status: "merged", assignee: "이서연", labels: ["backend"], createdAt: "2026-08-25", mappedTask: "Repository 목록 조회 API" },
  { id: "i3", number: 24, title: "LLM API 연동 시 타임아웃 발생", type: "issue", status: "open", assignee: "이서연", labels: ["bug", "ai"], createdAt: "2026-09-01" },
  { id: "i4", number: 30, title: "Task Tree 컴포넌트 초기 구현", type: "pr", status: "merged", assignee: "박지민", labels: ["frontend"], createdAt: "2026-09-03", mappedTask: "Task Tree UI 렌더링" },
  { id: "i5", number: 33, title: "진행률 차트 색상 접근성 개선", type: "issue", status: "open", assignee: "박지민", labels: ["frontend", "a11y"], createdAt: "2026-09-05" },
  { id: "i6", number: 35, title: "모바일 반응형 레이아웃 대응", type: "issue", status: "closed", assignee: "최유진", labels: ["frontend"], createdAt: "2026-09-07" },
];
