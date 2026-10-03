import { describe, expect, it } from "vitest";
import {
  applyStatusChanges,
  countTaskNodes,
  buildTaskTree,
  calcFeatureProgress,
  calcProgress,
  calcTaskProgressRates,
  collectParentIds,
  countLeafStatuses,
  flattenTaskTree,
  statusOptionsFor,
} from "@/lib/task-tree";
import type { FlatTask } from "@/lib/domains/task";

/** 2주차에 수동으로 확인했던 케이스를 테스트로 고정한다. */

function task(
  id: string,
  parentId: string | null,
  status: FlatTask["status"] = "NOT_STARTED"
): FlatTask {
  return {
    id,
    projectId: "p1",
    parentId,
    title: id,
    status,
    progressRate: 0,
    assignee: null,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
  };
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

  it("서버 트리 응답처럼 리프에도 빈 children 배열을 둔다", () => {
    const tree = buildTaskTree([task("solo", null)]);
    expect(tree[0].children).toEqual([]);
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
    task("t1", null, "DONE"),
    task("t1-1", "t1", "DONE"),
    task("t1-2", "t1", "NOT_STARTED"),
    task("t2", null, "IN_PROGRESS"),
    task("t2-1", "t2", "DONE"),
  ];
  const tree = buildTaskTree(flat);

  it("상위 Task는 세지 않고 리프만 센다", () => {
    // 리프는 t1-1(DONE) · t1-2(NOT_STARTED) · t2-1(DONE) 세 건이다.
    expect(countLeafStatuses(tree)).toEqual({
      NOT_STARTED: 1,
      IN_PROGRESS: 0,
      DONE: 2,
    });
  });

  it("진행률은 완료 리프 비율을 반올림한 정수다", () => {
    expect(calcProgress(tree)).toBe(67);
  });

  it("Task가 없으면 0을 반환한다 (차트가 NaN으로 깨지지 않도록)", () => {
    expect(calcProgress([])).toBe(0);
    expect(countLeafStatuses([])).toEqual({ NOT_STARTED: 0, IN_PROGRESS: 0, DONE: 0 });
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
    task("t1", null, "IN_PROGRESS"),
    task("t1-1", "t1", "DONE"),
    task("t1-2", "t1", "NOT_STARTED"),
    task("t2", null, "DONE"),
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
    // t1의 상태는 IN_PROGRESS지만 하위 리프 2건 중 1건만 완료이므로 50이다.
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

describe("flattenTaskTree", () => {
  it("서버 트리 응답을 부모 → 자식 순서의 평탄 배열로 편다", () => {
    const tree = buildTaskTree([
      task("t1", null),
      task("t2", null),
      task("t1-1", "t1"),
      task("t1-1-a", "t1-1"),
    ]);

    expect(flattenTaskTree(tree).map((t) => t.id)).toEqual(["t1", "t1-1", "t1-1-a", "t2"]);
  });

  it("평탄 배열에는 children을 남기지 않는다", () => {
    const [flat] = flattenTaskTree(buildTaskTree([task("solo", null)]));
    expect("children" in flat).toBe(false);
  });

  it("buildTaskTree와 왕복하면 같은 트리가 된다", () => {
    const tree = buildTaskTree([task("a", null), task("b", "a"), task("c", "a")]);
    expect(buildTaskTree(flattenTaskTree(tree))).toEqual(tree);
  });
});

describe("applyStatusChanges", () => {
  it("상태 변경 응답의 changedAncestors를 id로 찾아 반영한다", () => {
    const tasks = [task("root", null), task("parent", "root"), task("leaf", "parent")];
    const next = applyStatusChanges(tasks, [
      { id: "parent", status: "IN_PROGRESS" },
      { id: "root", status: "IN_PROGRESS" },
    ]);

    expect(next.map((t) => t.status)).toEqual(["IN_PROGRESS", "IN_PROGRESS", "NOT_STARTED"]);
    // 원본은 그대로 둔다(React 상태 갱신).
    expect(tasks[0].status).toBe("NOT_STARTED");
  });

  it("바뀐 상위 Task가 없으면 같은 배열을 돌려준다", () => {
    const tasks = [task("a", null)];
    expect(applyStatusChanges(tasks, [])).toBe(tasks);
  });
});

describe("statusOptionsFor (서버 상태 전이 표)", () => {
  function nodeOf(flat: FlatTask[], id: string) {
    function find(nodes: ReturnType<typeof buildTaskTree>): ReturnType<typeof buildTaskTree>[number] | undefined {
      for (const node of nodes) {
        if (node.id === id) return node;
        const found = find(node.children);
        if (found) return found;
      }
    }
    return find(buildTaskTree(flat))!;
  }

  it("DONE에서는 NOT_STARTED로 되돌릴 수 없고 IN_PROGRESS(재오픈)만 고를 수 있다", () => {
    const options = statusOptionsFor(nodeOf([task("a", null, "DONE")], "a"));
    expect(options).toEqual([{ status: "IN_PROGRESS" }]);
  });

  it("NOT_STARTED에서는 IN_PROGRESS와 DONE을 고를 수 있다", () => {
    const options = statusOptionsFor(nodeOf([task("a", null)], "a"));
    expect(options.map((o) => o.status)).toEqual(["IN_PROGRESS", "DONE"]);
  });

  it("완료되지 않은 하위 Task가 있으면 DONE을 이유와 함께 막는다 (409 TASK_CHILDREN_NOT_DONE 예방)", () => {
    const flat = [
      task("p", null, "IN_PROGRESS"),
      task("c1", "p", "DONE"),
      task("c2", "p", "IN_PROGRESS"),
    ];
    const done = statusOptionsFor(nodeOf(flat, "p")).find((o) => o.status === "DONE");
    expect(done?.disabledReason).toBe("완료되지 않은 하위 Task 1개");
  });

  it("하위 Task가 모두 DONE이면 DONE을 고를 수 있다", () => {
    const flat = [task("p", null, "IN_PROGRESS"), task("c1", "p", "DONE")];
    const done = statusOptionsFor(nodeOf(flat, "p")).find((o) => o.status === "DONE");
    expect(done?.disabledReason).toBeUndefined();
  });
});
