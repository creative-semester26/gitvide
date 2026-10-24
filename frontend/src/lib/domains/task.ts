import { buildTaskTree } from "@/lib/task-tree";
import { mockMembers, type UserSummary } from "@/lib/domains/member";

/**
 * Task 타입은 팀원 A의 Task API(docs/api/api-tasks.md, 5주차) 응답을 그대로 따른다.
 * 화면 문구(미시작·진행 중·완료)는 TASK_STATUS_LABEL로만 바꿔 보여주고, 데이터는 서버 enum을 쓴다.
 */
export type TaskStatus = "NOT_STARTED" | "IN_PROGRESS" | "DONE";

export const TASK_STATUSES: TaskStatus[] = ["NOT_STARTED", "IN_PROGRESS", "DONE"];

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  NOT_STARTED: "미시작",
  IN_PROGRESS: "진행 중",
  DONE: "완료",
};

/**
 * 서버가 허용하는 상태 전이(docs/api/api-tasks.md "허용하는 전이" 표).
 * DONE → NOT_STARTED는 진행 이력을 왜곡하므로 막혀 있고, 다시 열 때는 IN_PROGRESS로 간다.
 * 화면은 이 표에 없는 선택지를 처음부터 보여주지 않는다(누르고 나서 400을 받지 않도록).
 */
export const ALLOWED_STATUS_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  NOT_STARTED: ["IN_PROGRESS", "DONE"],
  IN_PROGRESS: ["NOT_STARTED", "DONE"],
  DONE: ["IN_PROGRESS"],
};

/** Task 담당자. 담당자가 없으면 null이다. id는 Member id가 아니라 사용자(User) id다. */
export type TaskAssignee = UserSummary;

/** Task 한 건(서버 TaskView). 트리 조회 응답의 노드에서 children을 뺀 형태다. */
export type FlatTask = {
  id: string;
  projectId: string;
  parentId: string | null;
  title: string;
  status: TaskStatus;
  /** Issue/PR 기반 진행률 캐시(0~100). 팀원 B의 계산 로직이 갱신하며 Task API로는 바꾸지 않는다. */
  progressRate: number;
  assignee: TaskAssignee | null;
  createdAt: string;
  updatedAt: string;
};

/** GET /projects/:projectId/tasks 응답의 노드. 서버가 부모-자식으로 조립해 내려준다. */
export type Task = FlatTask & { children: Task[] };

/** 상태 변경으로 서버가 자동으로 바꾼 상위 Task 한 건. */
export type TaskStatusChange = { id: string; status: TaskStatus };

/** PATCH /projects/:projectId/tasks/:taskId/status 응답. changedAncestors는 가까운 부모부터. */
export type TaskStatusUpdateResult = {
  task: FlatTask;
  changedAncestors: TaskStatusChange[];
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

const [kim, lee, park, choi] = mockMembers.map((member) => member.user);
const MOCK_CREATED_AT = "2026-09-28T00:00:00.000Z";

function mockTask(
  id: string,
  parentId: string | null,
  title: string,
  status: TaskStatus,
  assignee: TaskAssignee | null
): FlatTask {
  return {
    id,
    projectId: "1",
    parentId,
    title,
    status,
    progressRate: 0,
    assignee,
    createdAt: MOCK_CREATED_AT,
    updatedAt: MOCK_CREATED_AT,
  };
}

/**
 * 프로젝트 "1"의 목업 Task. 상태는 서버 규칙을 지키도록 맞춰 두었다
 * (하위가 시작됐으면 상위는 NOT_STARTED가 아니고, 상위가 DONE이면 하위도 모두 DONE).
 */
export const mockFlatTasks: FlatTask[] = [
  mockTask("t1", null, "회원 인증 및 프로젝트 관리", "DONE", kim),
  mockTask("t1-1", "t1", "GitHub OAuth 로그인 구현", "DONE", kim),
  mockTask("t1-2", "t1", "JWT 토큰 발급/갱신 처리", "DONE", kim),
  mockTask("t2", null, "GitHub 연동 및 AI 기능 분해", "IN_PROGRESS", lee),
  mockTask("t2-1", "t2", "Repository 목록 조회 API", "DONE", lee),
  mockTask("t2-2", "t2", "LLM API 연동 모듈 구현", "IN_PROGRESS", lee),
  mockTask("t2-3", "t2", "Issue/PR 상태 기반 진행률 계산", "NOT_STARTED", lee),
  mockTask("t3", null, "Dashboard 및 핵심 화면", "IN_PROGRESS", park),
  mockTask("t3-1", "t3", "Task Tree UI 렌더링", "DONE", park),
  mockTask("t3-2", "t3", "진행률 차트 컴포넌트", "IN_PROGRESS", park),
  mockTask("t4", null, "UI/UX 및 GitHub 연동 화면", "NOT_STARTED", choi),
  mockTask("t4-1", "t4", "반응형 레이아웃 구현", "NOT_STARTED", choi),
  mockTask("t4-2", "t4", "Issue/PR 매핑 UI", "NOT_STARTED", null),
];

export const mockTaskTree: Task[] = buildTaskTree(mockFlatTasks);
