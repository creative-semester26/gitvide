import { buildTaskTree } from "@/lib/task-tree";

export type TaskStatus = "미시작" | "진행 중" | "완료";

export type Task = {
  id: string;
  title: string;
  status: TaskStatus;
  assignee: string;
  linkedIssue?: string;
  children?: Task[];
};

/** 백엔드가 계층 구조를 parentId로만 표현해 평탄한 배열로 응답하는 경우의 형태. */
export type FlatTask = {
  id: string;
  parentId: string | null;
  title: string;
  status: TaskStatus;
  assignee: string;
  linkedIssue?: string;
};

/**
 * AI Task 생성(POST /projects/{id}/task-generations) 응답의 한 노드. 팀원 B 구현 기준으로
 * 서버가 호출 즉시 저장하고 제목·하위 구조만 돌려준다(id·담당자·상태 없음 — 필요하면 Task 목록을 다시 조회).
 */
export type GeneratedTaskNode = {
  title: string;
  children: GeneratedTaskNode[];
};

export type FeatureProgress = {
  id: string;
  label: string;
  percentage: number;
};

/**
 * 팀원 A·B와 협의 중인 Task 조회 API가 평탄 배열로 확정될 경우를 가정한 목업 응답.
 * MSW 전환 시: 이 배열을 GET /api/projects/:id/tasks 핸들러의 응답으로 옮긴다.
 * 화면에서는 buildTaskTree로 중첩 구조로 변환해 사용한다.
 */
export const mockFlatTasks: FlatTask[] = [
  { id: "t1", parentId: null, title: "회원 인증 및 프로젝트 관리", status: "완료", assignee: "김도현" },
  { id: "t1-1", parentId: "t1", title: "GitHub OAuth 로그인 구현", status: "완료", assignee: "김도현", linkedIssue: "#12" },
  { id: "t1-2", parentId: "t1", title: "JWT 토큰 발급/갱신 처리", status: "완료", assignee: "김도현", linkedIssue: "#15" },
  { id: "t2", parentId: null, title: "GitHub 연동 및 AI 기능 분해", status: "진행 중", assignee: "이서연" },
  { id: "t2-1", parentId: "t2", title: "Repository 목록 조회 API", status: "완료", assignee: "이서연", linkedIssue: "#21" },
  { id: "t2-2", parentId: "t2", title: "LLM API 연동 모듈 구현", status: "진행 중", assignee: "이서연", linkedIssue: "#24" },
  { id: "t2-3", parentId: "t2", title: "Issue/PR 상태 기반 진행률 계산", status: "미시작", assignee: "이서연" },
  { id: "t3", parentId: null, title: "Dashboard 및 핵심 화면", status: "진행 중", assignee: "박지민" },
  { id: "t3-1", parentId: "t3", title: "Task Tree UI 렌더링", status: "완료", assignee: "박지민", linkedIssue: "#30" },
  { id: "t3-2", parentId: "t3", title: "진행률 차트 컴포넌트", status: "진행 중", assignee: "박지민" },
  { id: "t4", parentId: null, title: "UI/UX 및 GitHub 연동 화면", status: "미시작", assignee: "최유진" },
  { id: "t4-1", parentId: "t4", title: "반응형 레이아웃 구현", status: "미시작", assignee: "최유진" },
  { id: "t4-2", parentId: "t4", title: "Issue/PR 매핑 UI", status: "미시작", assignee: "최유진" },
];

export const mockTaskTree: Task[] = buildTaskTree(mockFlatTasks);
