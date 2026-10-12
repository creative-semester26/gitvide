import type { MemberRole } from "@/lib/domains/member";

/**
 * 역할별로 화면에서 보여줄 작업. 기준은 팀원 A의 권한 표(backend docs/api-projects.md,
 * docs/api-tasks.md)이며, 최종 판단은 서버가 한다(403 PROJECT_ACCESS_DENIED 등).
 * 화면은 눌러도 거부될 버튼을 처음부터 숨겨 실패를 겪지 않게 하는 역할만 한다.
 */
export const permissions = {
  /** 이름·설명 수정: OWNER, ADMIN */
  canEditProject(role: MemberRole) {
    return role === "OWNER" || role === "ADMIN";
  },
  /** GitHub 저장소 목록 조회·연결·해제: OWNER, ADMIN (backend docs/api-github.md) */
  canManageRepository(role: MemberRole) {
    return role === "OWNER" || role === "ADMIN";
  },
  /** 프로젝트 삭제: OWNER만 */
  canDeleteProject(role: MemberRole) {
    return role === "OWNER";
  },
  /** Task 삭제(하위 포함): OWNER, ADMIN. 조회·생성·수정·상태 변경은 모든 멤버가 할 수 있다. */
  canDeleteTask(role: MemberRole) {
    return role === "OWNER" || role === "ADMIN";
  },
};
