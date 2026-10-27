import { LeafStatusCounts, ProjectProgressResult } from '../progress.calculator';

/**
 * GET /projects/:projectId/progress 응답. 프론트 ProjectProgress 타입(frontend/src/lib/services/project.ts)과
 * 목 API(db.projects.progress)의 { projectProgress, tasks: [{ taskId, progressRate }] }를 그대로 따르고,
 * 리프 상태별 개수(leafCounts)만 덧붙인다.
 */
export interface ProjectProgressResponseDto {
  /** 0~100 정수 */
  projectProgress: number;
  leafCounts: LeafStatusCounts;
  /** 트리 순서(부모 → 자식). 리프는 0 또는 100, 상위 Task는 하위 리프 기준 */
  tasks: Array<{ taskId: string; progressRate: number }>;
}

export const toProjectProgressResponse = (result: ProjectProgressResult): ProjectProgressResponseDto => ({
  projectProgress: result.projectProgress,
  leafCounts: result.leafCounts,
  tasks: result.tasks.map(({ taskId, progressRate }) => ({ taskId, progressRate })),
});
