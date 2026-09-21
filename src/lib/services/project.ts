import { apiGet } from "@/lib/api";
import type { MemberProgress } from "@/lib/domains/member";
import type { Project } from "@/lib/domains/project";
import type { FlatTask } from "@/lib/domains/task";

/**
 * 프로젝트·Task 조회 호출을 모아 둔다. 화면이 경로 문자열을 직접 쓰지 않도록 하는 것이 목적이며,
 * Task CRUD 경로는 팀원 A와 아직 확정 전이라 기존 경로를 그대로 감싸고 있다.
 */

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
};
