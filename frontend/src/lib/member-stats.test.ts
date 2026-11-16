import { describe, expect, it } from "vitest";
import { calcMemberStats, calcMemberWorkload } from "@/lib/member-stats";
import type { Member } from "@/lib/domains/member";
import type { FlatTask } from "@/lib/domains/task";

function member(index: number, name: string): Member {
  return {
    id: `m${index}`,
    role: "MEMBER",
    createdAt: "2026-10-01T00:00:00.000Z",
    user: { id: `u${index}`, githubId: String(index), githubLogin: null, name, profileUrl: null },
  };
}

const members: Member[] = [member(1, "김도현"), member(2, "이서연")];

/** assignee는 사용자 id. 실제 응답처럼 담당자 객체로 감싼다. */
function task(
  id: string,
  parentId: string | null,
  assigneeUserId: string | null,
  status: FlatTask["status"] = "NOT_STARTED"
): FlatTask {
  return {
    id,
    projectId: "p1",
    parentId,
    title: id,
    status,
    progressRate: 0,
    assignee: assigneeUserId
      ? { id: assigneeUserId, githubLogin: null, name: "아무개", profileUrl: null }
      : null,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
  };
}

describe("calcMemberStats", () => {
  it("담당 건수와 완료율을 Task 데이터에서 산출한다", () => {
    const stats = calcMemberStats(members, [
      task("t1", null, "u1", "DONE"),
      task("t1-1", "t1", "u1", "DONE"),
      task("t1-2", "t1", "u1", "NOT_STARTED"),
      task("t2", null, "u2", "IN_PROGRESS"),
      task("t2-1", "t2", "u2", "DONE"),
    ]);

    expect(stats[0]).toMatchObject({ assignedCount: 2, completionRate: 50 });
    expect(stats[1]).toMatchObject({ assignedCount: 1, completionRate: 100 });
  });

  it("상위 Task는 세지 않는다 (진행률 계산과 같은 규칙)", () => {
    const stats = calcMemberStats(members, [
      task("p", null, "u1", "DONE"),
      task("c", "p", "u2", "DONE"),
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
      task("a", null, "u1", "DONE"),
      task("b", null, "u1", "NOT_STARTED"),
      task("c", null, "u1", "NOT_STARTED"),
    ]);
    expect(stats[0].completionRate).toBe(33);
  });

  it("담당자가 없는 Task는 누구에게도 세지 않는다", () => {
    const stats = calcMemberStats(members, [task("a", null, null, "DONE")]);
    expect(stats.map((s) => s.assignedCount)).toEqual([0, 0]);
  });

  it("이름이 아니라 사용자 id로 담당자를 맞춘다 (동명이인 구분)", () => {
    const twins = [member(1, "김민수"), member(2, "김민수")];
    const stats = calcMemberStats(twins, [task("a", null, "u2", "DONE")]);
    expect(stats.map((s) => s.assignedCount)).toEqual([0, 1]);
  });
});

describe("calcMemberWorkload", () => {
  const team: Member[] = [member(1, "김도현"), member(2, "이서연"), member(3, "박지훈")];

  it("담당 리프 Task를 상태별로 센다(상위 Task는 세지 않는다)", () => {
    const rows = calcMemberWorkload(team, [
      task("root", null, "u1", "IN_PROGRESS"),
      task("a", "root", "u1", "DONE"),
      task("b", "root", "u1", "IN_PROGRESS"),
      task("c", null, "u2"),
    ]);
    expect(rows[0].counts).toEqual({ NOT_STARTED: 0, IN_PROGRESS: 1, DONE: 1 });
    expect(rows[0].total).toBe(2);
    expect(rows[1].counts).toEqual({ NOT_STARTED: 1, IN_PROGRESS: 0, DONE: 0 });
    expect(rows[2].total).toBe(0);
  });

  it("팀 평균의 1.5배 이상이고 3개 이상 맡은 팀원만 많다고 표시한다", () => {
    // 6 · 1 · 2개 → 평균 3, 6개는 2배
    const tasks = [
      ...Array.from({ length: 6 }, (_, i) => task(`u1-${i}`, null, "u1")),
      task("u2-0", null, "u2"),
      task("u3-0", null, "u3"),
      task("u3-1", null, "u3"),
    ];
    const rows = calcMemberWorkload(team, tasks);
    expect(rows.map((r) => r.overloaded)).toEqual([true, false, false]);
    expect(rows[0].ratio).toBe(2);
  });

  it("평균이 작으면 배수가 커도 3개 미만은 강조하지 않고, Task가 없으면 배수는 null", () => {
    const rows = calcMemberWorkload(team, [task("x", null, "u1"), task("y", null, "u1")]);
    expect(rows[0].overloaded).toBe(false);
    expect(calcMemberWorkload(team, []).every((r) => r.ratio === null && !r.overloaded)).toBe(true);
  });
});
