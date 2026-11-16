/**
 * 다른 팀원의 화면이나 서버 계약이 바뀔 수 있는 진입점을 한곳에서 켜고 끄는 스위치.
 */

/**
 * "이 레포로 Task Tree 만들기"(11회차 D 진입 카드). 확인 화면(초안 다듬기·저장)은 D가 만들었다
 * (`src/app/projects/[id]/tasks/from-repository/`). 서버 계약이 "협의 전 초안"이라
 * 바뀌어 화면을 잠시 막아야 할 때 false로 끈다.
 */
export const FEATURE_REPOSITORY_TASK_DRAFT = true;

/** 확인 화면 주소 */
export function repositoryTaskDraftPath(projectId: string) {
  return `/projects/${projectId}/tasks/from-repository`;
}
