import type { Member, MemberProgress } from "@/lib/domains/member";
import type { FlatTask, TaskStatus } from "@/lib/domains/task";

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

/** 팀 평균의 이 배수 이상을 맡으면 업무량이 많다고 표시한다(로드맵 10회차 Plus 스펙의 예시 값). */
export const WORKLOAD_OVERLOAD_RATIO = 1.5;
/** 평균이 작을 때 1~2개 차이로 강조되지 않도록 둔 최소 담당 수. */
export const WORKLOAD_OVERLOAD_MIN = 3;

export type MemberWorkload = {
  memberId: string;
  name: string;
  counts: Record<TaskStatus, number>;
  total: number;
  /** 팀 평균 대비 배수(소수 첫째 자리). 평균이 0이면 null */
  ratio: number | null;
  overloaded: boolean;
};

/**
 * 팀원별 업무량(Plus 기능, 로드맵 10회차): 담당 리프 Task를 미시작·진행 중·완료로 나눠 센다.
 * calcMemberStats와 같이 리프만 센다. 평균은 담당이 없는 팀원까지 포함한 팀 전체 평균이다.
 * 평균의 1.5배 이상이고 3개 이상 맡은 팀원을 overloaded로 표시한다(화면은 색만으로 강조하지 않는다).
 */
export function calcMemberWorkload(members: Member[], tasks: FlatTask[]): MemberWorkload[] {
  const parentIds = new Set(
    tasks.map((t) => t.parentId).filter((id): id is string => !!id)
  );
  const leaves = tasks.filter((t) => !parentIds.has(t.id));

  const rows = members.map((member) => {
    const counts: Record<TaskStatus, number> = { NOT_STARTED: 0, IN_PROGRESS: 0, DONE: 0 };
    for (const task of leaves) {
      if (task.assignee?.id === member.user.id) counts[task.status] += 1;
    }
    return {
      memberId: member.id,
      name: member.user.name,
      counts,
      total: counts.NOT_STARTED + counts.IN_PROGRESS + counts.DONE,
    };
  });

  const average = rows.length === 0 ? 0 : rows.reduce((sum, r) => sum + r.total, 0) / rows.length;
  return rows.map((row) => {
    const ratio = average === 0 ? null : Math.round((row.total / average) * 10) / 10;
    return {
      ...row,
      ratio,
      overloaded:
        ratio !== null &&
        row.total >= WORKLOAD_OVERLOAD_MIN &&
        row.total >= average * WORKLOAD_OVERLOAD_RATIO,
    };
  });
}
