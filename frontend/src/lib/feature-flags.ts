/**
 * 다른 팀원의 화면이 준비될 때까지 진입점만 먼저 만들어 두고 숨기는 스위치.
 * 빈 페이지로 보내지 않으려고 기본은 꺼 둔다.
 */

/**
 * "이 레포로 Task Tree 만들기"(11회차 D 진입 버튼). 버튼이 가는 확인 화면(초안 미리보기·수정·저장)은
 * 팀원 C의 10회차 몫이다. 그 화면이 생기면 true로 바꾼다(docs/handoff/2026-11-member-d-to-c.md).
 */
export const FEATURE_REPOSITORY_TASK_DRAFT = false;

/** 확인 화면 주소(팀원 C와 협의 중인 제안). */
export function repositoryTaskDraftPath(projectId: string) {
  return `/projects/${projectId}/tasks/from-repository`;
}
