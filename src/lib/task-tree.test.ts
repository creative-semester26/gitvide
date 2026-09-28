import { describe, expect, it } from "vitest";
import {
  countTaskNodes,
  buildTaskTree,
  calcFeatureProgress,
  calcProgress,
  calcTaskProgressRates,
  collectParentIds,
  countLeafStatuses,
} from "@/lib/task-tree";
import type { FlatTask } from "@/lib/domains/task";

/** 2주차에 수동으로 확인했던 케이스를 테스트로 고정한다. */

function task(
  id: string,
  parentId: string | null,
  status: FlatTask["status"] = "미시작"
): FlatTask {
  return { id, parentId, title: id, status, assignee: "테스터" };
}

describe("buildTaskTree", () => {
  it("parentId 평탄 배열을 중첩 트리로 바꾼다", () => {
    const tree = buildTaskTree([
      task("t1", null),
      task("t1-1", "t1"),
      task("t1-2", "t1"),
      task("t2", null),
    ]);

    expect(tree.map((t) => t.id)).toEqual(["t1", "t2"]);
    expect(tree[0].children?.map((t) => t.id)).toEqual(["t1-1", "t1-2"]);
  });

  it("3단계 이상 중첩도 깊이 제한 없이 변환한다", () => {
    const tree = buildTaskTree([
      task("a", null),
      task("b", "a"),
      task("c", "b"),
      task("d", "c"),
    ]);

    expect(tree[0].children?.[0].children?.[0].children?.[0].id).toBe("d");
  });

  it("형제 Task의 입력 순서를 그대로 유지한다", () => {
    const tree = buildTaskTree([
      task("p", null),
      task("c3", "p"),
      task("c1", "p"),
      task("c2", "p"),
    ]);

    expect(tree[0].children?.map((t) => t.id)).toEqual(["c3", "c1", "c2"]);
  });

  it("리프 노드에는 children 키를 만들지 않는다", () => {
    const tree = buildTaskTree([task("solo", null)]);
    expect("children" in tree[0]).toBe(false);
  });

  it("부모가 응답에 없는 Task는 유실시키지 않고 루트로 올린다", () => {
    const tree = buildTaskTree([task("orphan", "missing-parent")]);
    expect(tree.map((t) => t.id)).toEqual(["orphan"]);
  });

  it("빈 배열을 넣으면 빈 트리를 돌려준다", () => {
    expect(buildTaskTree([])).toEqual([]);
  });
});

describe("집계", () => {
  const flat = [
    task("t1", null, "완료"),
    task("t1-1", "t1", "완료"),
    task("t1-2", "t1", "미시작"),
    task("t2", null, "진행 중"),
    task("t2-1", "t2", "완료"),
  ];
  const tree = buildTaskTree(flat);

  it("상위 Task는 세지 않고 리프만 센다", () => {
    // 리프는 t1-1(완료) · t1-2(미시작) · t2-1(완료) 세 건이다.
    expect(countLeafStatuses(tree)).toEqual({
      미시작: 1,
      "진행 중": 0,
      완료: 2,
    });
  });

  it("진행률은 완료 리프 비율을 반올림한 정수다", () => {
    expect(calcProgress(tree)).toBe(67);
  });

  it("Task가 없으면 0을 반환한다 (차트가 NaN으로 깨지지 않도록)", () => {
    expect(calcProgress([])).toBe(0);
    expect(countLeafStatuses([])).toEqual({ 미시작: 0, "진행 중": 0, 완료: 0 });
  });

  it("기능별 진행도는 최상위 Task 단위로 산출한다", () => {
    expect(calcFeatureProgress(tree)).toEqual([
      { id: "t1", label: "t1", percentage: 50 },
      { id: "t2", label: "t2", percentage: 100 },
    ]);
  });

  it("펼침 초기값으로 쓸 부모 id만 모은다", () => {
    expect(collectParentIds(tree)).toEqual(["t1", "t2"]);
  });
});

describe("calcTaskProgressRates", () => {
  const tree = buildTaskTree([
    task("t1", null, "진행 중"),
    task("t1-1", "t1", "완료"),
    task("t1-2", "t1", "미시작"),
    task("t2", null, "완료"),
  ]);

  it("모든 Task에 대해 진행률을 만든다 (서버 progress 응답과 같은 형태)", () => {
    expect(calcTaskProgressRates(tree)).toEqual([
      { taskId: "t1", progressRate: 50 },
      { taskId: "t1-1", progressRate: 100 },
      { taskId: "t1-2", progressRate: 0 },
      { taskId: "t2", progressRate: 100 },
    ]);
  });

  it("상위 Task의 진행률은 자기 상태가 아니라 하위 리프에서 나온다", () => {
    const rates = calcTaskProgressRates(tree);
    // t1의 상태는 '진행 중'이지만 하위 리프 2건 중 1건만 완료이므로 50이다.
    expect(rates.find((r) => r.taskId === "t1")?.progressRate).toBe(50);
  });
});

describe("countTaskNodes", () => {
  it("AI 생성 트리의 상위·하위 노드를 모두 센다", () => {
    expect(
      countTaskNodes([
        { title: "A", children: [{ title: "A-1", children: [{ title: "A-1-a", children: [] }] }] },
        { title: "B", children: [] },
      ])
    ).toBe(4);
  });

  it("빈 트리는 0", () => {
    expect(countTaskNodes([])).toBe(0);
  });
});
