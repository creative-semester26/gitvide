import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api";
import type { MemberProgress } from "@/lib/domains/member";
import type { Project } from "@/lib/domains/project";
import type { FlatTask, TaskStatus } from "@/lib/domains/task";

/**
 * 프로젝트·Task 호출을 모아 둔다. 화면이 경로 문자열을 직접 쓰지 않도록 하는 것이 목적이며,
 * Task CRUD 경로는 팀원 A와 아직 확정 전이라 기존 경로(`/api/projects/{id}/tasks/...`)를
 * 그대로 감싸고 있다. 경로가 바뀌면 이 파일만 고치면 된다.
 */

export type CreateTaskInput = {
  title: string;
  assignee: string;
  status?: TaskStatus;
  parentId?: string | null;
  linkedIssue?: string;
};

/** GET /api/projects/{id}/progress 응답 (팀원 B 명세 ⑨). */
export type ProjectProgress = {
  /** 0~100 정수 */
  projectProgress: number;
  tasks: Array<{ taskId: string; progressRate: number }>;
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

  update(projectId: string, patch: Partial<{ name: string; description: string }>) {
    return apiPatch<Project>(`/api/projects/${projectId}`, patch);
  },

  remove(projectId: string) {
    return apiDelete<null>(`/api/projects/${projectId}`);
  },

  /** 담당 건수·완료율은 서버가 Task 데이터에서 산출해 내려준다. */
  members(projectId: string) {
    return apiGet<MemberProgress[]>(`/api/projects/${projectId}/members`);
  },

  /** 계층 구조는 parentId 평탄 배열로 받아 화면에서 buildTaskTree로 변환한다. */
  tasks(projectId: string) {
    return apiGet<FlatTask[]>(`/api/projects/${projectId}/tasks`);
  },

  /** 진행률은 서버가 계산한 정수를 그대로 쓴다(프론트 임시 계산 대체). */
  progress(projectId: string) {
    return apiGet<ProjectProgress>(`/api/projects/${projectId}/progress`);
  },

  createTask(projectId: string, input: CreateTaskInput) {
    return apiPost<FlatTask>(`/api/projects/${projectId}/tasks`, input);
  },

  updateTask(
    projectId: string,
    taskId: string,
    patch: Partial<Omit<FlatTask, "id">>
  ) {
    return apiPatch<FlatTask>(
      `/api/projects/${projectId}/tasks/${taskId}`,
      patch
    );
  },

  deleteTask(projectId: string, taskId: string) {
    return apiDelete<null>(`/api/projects/${projectId}/tasks/${taskId}`);
  },
};
