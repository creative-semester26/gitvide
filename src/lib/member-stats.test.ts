import { describe, expect, it } from "vitest";
import { calcMemberStats } from "@/lib/member-stats";
import type { Member } from "@/lib/domains/member";
import type { FlatTask } from "@/lib/domains/task";

const members: Member[] = [
  { id: "m1", name: "김도현", role: "Backend", avatarFallback: "김" },
  { id: "m2", name: "이서연", role: "Backend", avatarFallback: "이" },
];

function task(
  id: string,
  parentId: string | null,
  assignee: string,
  status: FlatTask["status"] = "미시작"
): FlatTask {
  return { id, parentId, title: id, status, assignee };
}

describe("calcMemberStats", () => {
  it("담당 건수와 완료율을 Task 데이터에서 산출한다", () => {
    const stats = calcMemberStats(members, [
      task("t1", null, "김도현", "완료"),
      task("t1-1", "t1", "김도현", "완료"),
      task("t1-2", "t1", "김도현", "미시작"),
      task("t2", null, "이서연", "진행 중"),
      task("t2-1", "t2", "이서연", "완료"),
    ]);

    expect(stats[0]).toMatchObject({ assignedCount: 2, completionRate: 50 });
    expect(stats[1]).toMatchObject({ assignedCount: 1, completionRate: 100 });
  });

  it("상위 Task는 세지 않는다 (진행률 계산과 같은 규칙)", () => {
    const stats = calcMemberStats(members, [
      task("p", null, "김도현", "완료"),
      task("c", "p", "이서연", "완료"),
    ]);

    // p는 자식이 있으므로 김도현의 담당 건수에 포함되지 않는다.
    expect(stats[0].assignedCount).toBe(0);
    expect(stats[1].assignedCount).toBe(1);
  });

  it("담당 Task가 없으면 0%로 둔다 (0으로 나누지 않도록)", () => {
    const stats = calcMemberStats(members, []);
    expect(stats).toEqual([
      { ...members[0], assignedCount: 0, completionRate: 0 },
      { ...members[1], assignedCount: 0, completionRate: 0 },
    ]);
  });

  it("완료율은 반올림한 정수다", () => {
    const stats = calcMemberStats(members, [
      task("a", null, "김도현", "완료"),
      task("b", null, "김도현", "미시작"),
      task("c", null, "김도현", "미시작"),
    ]);
    expect(stats[0].completionRate).toBe(33);
  });
});
