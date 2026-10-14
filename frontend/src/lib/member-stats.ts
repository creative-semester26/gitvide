import type { Member, MemberProgress } from "@/lib/domains/member";
import type { FlatTask } from "@/lib/domains/task";

/**
 * 팀원별 담당 Task 수와 완료율을 Task 데이터에서 산출한다.
 * 실제 멤버 API에는 진행 지표가 없어(팀원 A, 4주차 확인) 5주차에 프론트 산출로 확정했다.
 * Task 담당자는 사용자 id(assignee.id)로 내려오므로 Member의 user.id와 맞춘다 — 이름은 겹칠 수 있다.
 * 진행률 계산(calcProgress)과 같은 규칙으로 리프 Task만 센다. 상위 Task는 하위의 묶음이라
 * 함께 세면 같은 일을 두 번 세게 된다.
 */
export function calcMemberStats(
  members: Member[],
  tasks: FlatTask[]
): MemberProgress[] {
  const parentIds = new Set(
    tasks.map((t) => t.parentId).filter((id): id is string => !!id)
  );
  const leaves = tasks.filter((t) => !parentIds.has(t.id));

  return members.map((member) => {
    const assigned = leaves.filter((t) => t.assignee?.id === member.user.id);
    const done = assigned.filter((t) => t.status === "DONE").length;
    return {
      ...member,
      assignedCount: assigned.length,
      // 담당 Task가 없으면 0으로 둔다(0으로 나누지 않기 위해).
      completionRate:
        assigned.length === 0 ? 0 : Math.round((done / assigned.length) * 100),
    };
  });
}
