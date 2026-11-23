import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api";
import type { Member, MemberRole } from "@/lib/domains/member";
import type { Project } from "@/lib/domains/project";
import type {
  FlatTask,
  GeneratedTaskNode,
  Task,
  TaskStatus,
  TaskStatusUpdateResult,
} from "@/lib/domains/task";

/**
 * 프로젝트·멤버·Task 호출을 모아 둔다. 화면이 경로 문자열을 직접 쓰지 않도록 하는 것이 목적이다.
 * 프로젝트·멤버는 팀원 A의 docs/api/api-projects.md(4주차), Task는 docs/api/api-tasks.md(5주차) 기준이다.
 */

/** POST /projects/:projectId/tasks. 상태는 서버가 항상 NOT_STARTED로 만든다. */
export type CreateTaskInput = {
  title: string;
  /** 생략하거나 null이면 최상위 Task */
  parentId?: string | null;
  /** 담당자 사용자 id(Member.user.id). 생략하면 담당자 없음 */
  assigneeId?: string | null;
};

/**
 * PATCH /projects/:projectId/tasks/:taskId. 하나 이상 보낸다.
 * status는 이 API로 바꿀 수 없다(보내면 VALIDATION_ERROR) — updateTaskStatus를 쓴다.
 * parentId: null은 최상위로 이동, assigneeId: null은 담당자 해제.
 */
export type UpdateTaskInput = {
  title?: string;
  parentId?: string | null;
  assigneeId?: string | null;
};

/** PATCH /projects/:projectId 응답. 목록·상세와 달리 myRole·memberCount가 없다. */
export type ProjectFields = Omit<Project, "myRole" | "memberCount" | "taskCount" | "progress">;

/** PATCH /projects/:projectId 요청 본문. 보낸 필드만 바뀐다. */
export type ProjectUpdateInput = Partial<{
  name: string;
  description: string;
  dueDate: string | null;
  discordWebhookUrl: string | null;
}>;

/** POST /projects/:projectId/discord-summaries 응답 */
export type DiscordSummaryResult = { sentAt: string; content: string };

/**
 * GET /api/projects/{id}/progress 응답. 팀원 B의 8주차 구현(docs/api/api-github.md "진행률 (Dashboard)").
 * 프론트 calcProgress·calcTaskProgressRates와 같은 규칙이다(백엔드 progress.frontend-parity.spec.ts).
 */
export type ProjectProgress = {
  /** 0~100 정수. 리프 Task가 없으면 0 */
  projectProgress: number;
  /** 리프 Task의 상태별 개수. total = notStarted + inProgress + done */
  leafCounts: { total: number; notStarted: number; inProgress: number; done: number };
  /** 트리 순서(부모 → 자식). 리프는 0 또는 100, 상위 Task는 하위 리프 기준 */
  tasks: Array<{ taskId: string; progressRate: number }>;
};

/** 정체 판정 이유. NO_LINK: 연결된 Issue/PR 없음, NO_RECENT_UPDATE: 마지막 활동 후 기준 일수 이상 */
export type StalledReason = "NO_LINK" | "NO_RECENT_UPDATE";

/**
 * GET /api/projects/{id}/stalled-tasks 응답(11회차 팀원 C, docs/api/api-github.md "정체 Task").
 * Discord 일일 요약과 같은 서버 판정(findStalledTasks)이다. 오래 멈춘 것부터 온다.
 */
export type StalledTasks = {
  stalledAfterDays: number;
  tasks: Array<{ id: string; title: string; reason: StalledReason; idleDays: number }>;
};

/** POST /projects/:projectId/members 요청 본문. role을 생략하면 MEMBER, ADMIN은 소유자만 지정할 수 있다. */
export type AddMemberInput = { githubLogin: string; role?: Exclude<MemberRole, "OWNER"> };

/** 고른 문서 중 AI에 넘기지 못한 이유(GitHub 조회 단계 + AI 입력 단계) */
export type DescriptionDraftSkipReason =
  | "NOT_FOUND"
  | "NOT_FILE"
  | "TOO_LARGE"
  | "NOT_TEXT"
  | "EMPTY"
  | "DUPLICATE_README"
  | "TOTAL_LIMIT"
  | "INVALID_PATH"
  | "UNSUPPORTED_EXTENSION"
  | "EXCLUDED";

/**
 * POST /projects/:projectId/description-drafts 응답(12회차 팀원 A, docs/api/api-projects.md).
 * 저장하지 않은 초안이다. name·description은 PATCH /projects/:projectId 검증을 그대로 통과한다.
 */
export type ProjectDescriptionDraft = {
  repositoryFullName: string;
  name: string;
  description: string;
  readme: { path: string; htmlUrl: string | null; truncated: boolean } | null;
  documents: Array<{ path: string; htmlUrl: string | null; truncated: boolean }>;
  skippedDocuments: Array<{ path: string; reason: DescriptionDraftSkipReason }>;
};

/** POST /api/projects/{id}/task-generations 응답. */
export type TaskGenerationResult = {
  tasks: GeneratedTaskNode[];
};

export const projectApi = {
  list() {
    return apiGet<Project[]>("/api/projects");
  },

  get(projectId: string) {
    return apiGet<Project>(`/api/projects/${projectId}`);
  },

  create(input: { name: string; description: string }) {
    return apiPost<Project>("/api/projects", input);
  },

  /**
   * OWNER·ADMIN만 가능(그 외 403 PROJECT_ACCESS_DENIED).
   * dueDate·discordWebhookUrl은 null 또는 빈 문자열로 해제한다(11회차, docs/api/api-projects.md).
   */
  update(projectId: string, patch: ProjectUpdateInput) {
    return apiPatch<ProjectFields>(`/api/projects/${projectId}`, patch);
  },

  /**
   * Discord 일일 요약을 지금 보낸다(설정 화면의 테스트 전송, OWNER·ADMIN).
   * 웹훅이 없으면 400 DISCORD_WEBHOOK_NOT_CONFIGURED, Discord가 거절하면 502 DISCORD_WEBHOOK_FAILED.
   */
  sendDiscordSummary(projectId: string) {
    return apiPost<DiscordSummaryResult>(`/api/projects/${projectId}/discord-summaries`);
  },

  /** OWNER만 가능(그 외 403 PROJECT_OWNER_REQUIRED). */
  remove(projectId: string) {
    return apiDelete<{ id: string }>(`/api/projects/${projectId}`);
  },

  /** 역할과 공개 프로필만 온다. 담당 건수·완료율은 calcMemberStats로 Task에서 산출한다. */
  members(projectId: string) {
    return apiGet<Member[]>(`/api/projects/${projectId}/members`);
  },

  /**
   * GitHub 아이디로 팀원을 초대한다(OWNER·ADMIN). GitVide에 한 번 이상 로그인한 사람만 찾을 수 있다.
   * 없으면 404 USER_NOT_FOUND, 이미 멤버면 409 PROJECT_MEMBER_ALREADY_EXISTS.
   */
  addMember(projectId: string, input: AddMemberInput) {
    return apiPost<Member>(`/api/projects/${projectId}/members`, input);
  },

  /**
   * 연결 저장소의 README와 고른 문서(최대 3개)로 프로젝트 제목·설명 초안을 받는다(12회차 팀원 A).
   * 저장하지 않지만 AI 호출 횟수를 하나 쓴다. 저장소가 없으면 404, README·문서가 모두 없으면 400.
   */
  createDescriptionDraft(projectId: string, documentPaths: string[] = []) {
    return apiPost<ProjectDescriptionDraft>(
      `/api/projects/${projectId}/description-drafts`,
      documentPaths.length > 0 ? { documentPaths } : undefined
    );
  },

  /** 서버가 parentId로 조립한 트리를 그대로 준다. 같은 부모 아래에서는 생성 순서. */
  tasks(projectId: string) {
    return apiGet<Task[]>(`/api/projects/${projectId}/tasks`);
  },

  /** 진행률은 서버가 계산한 정수를 그대로 쓴다. 프로젝트 멤버면 누구나 조회할 수 있다. */
  progress(projectId: string) {
    return apiGet<ProjectProgress>(`/api/projects/${projectId}/progress`);
  },

  /** 진행 중인데 멈춘 리프 Task. 프로젝트 멤버면 누구나 조회할 수 있다. */
  stalledTasks(projectId: string) {
    return apiGet<StalledTasks>(`/api/projects/${projectId}/stalled-tasks`);
  },

  /**
   * 응답은 만든 Task 한 건이다. 완료된 상위 Task 밑에 추가하면 서버가 상위를 IN_PROGRESS로
   * 다시 열지만, 상태 변경 API와 달리 바뀐 상위 목록(changedAncestors)은 응답에 없다.
   */
  createTask(projectId: string, input: CreateTaskInput) {
    return apiPost<FlatTask>(`/api/projects/${projectId}/tasks`, input);
  },

  updateTask(projectId: string, taskId: string, patch: UpdateTaskInput) {
    return apiPatch<FlatTask>(`/api/projects/${projectId}/tasks/${taskId}`, patch);
  },

  /**
   * 상태 전용 API. 허용되지 않는 전이는 400 TASK_INVALID_STATUS_TRANSITION,
   * 하위가 남은 상태에서 DONE은 409 TASK_CHILDREN_NOT_DONE. 같은 상태로 보내면 변경 없이 현재 값을 준다.
   */
  updateTaskStatus(projectId: string, taskId: string, status: TaskStatus) {
    return apiPatch<TaskStatusUpdateResult>(
      `/api/projects/${projectId}/tasks/${taskId}/status`,
      { status }
    );
  },

  /** 하위 Task까지 한 트랜잭션으로 지운다. OWNER·ADMIN만 가능. */
  deleteTask(projectId: string, taskId: string) {
    return apiDelete<{ id: string; deletedCount: number }>(
      `/api/projects/${projectId}/tasks/${taskId}`
    );
  },

  /**
   * AI Task 생성(4주차 확정 계약). 서버가 트리 전체를 한 트랜잭션으로 즉시 저장하므로
   * 프로젝트가 먼저 있어야 하고, 부분 저장은 없다(전부 저장되거나 전부 실패).
   * 사용자별 호출 제한을 넘으면 429 AI_RATE_LIMIT_EXCEEDED.
   */
  generateTasks(projectId: string, description: string) {
    return apiPost<TaskGenerationResult>(
      `/api/projects/${projectId}/task-generations`,
      { description }
    );
  },
};
