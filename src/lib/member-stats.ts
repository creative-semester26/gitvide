import type { Member, MemberProgress } from "@/lib/domains/member";
import type { FlatTask } from "@/lib/domains/task";

/**
 * 팀원별 담당 Task 수와 완료율을 Task 데이터에서 산출한다.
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
    const assigned = leaves.filter((t) => t.assignee === member.name);
    const done = assigned.filter((t) => t.status === "완료").length;
    return {
      ...member,
      assignedCount: assigned.length,
      // 담당 Task가 없으면 0으로 둔다(0으로 나누지 않기 위해).
      completionRate:
        assigned.length === 0 ? 0 : Math.round((done / assigned.length) * 100),
    };
  });
}
