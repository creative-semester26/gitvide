import { describe, expect, it } from "vitest";
import {
  applyStatusChanges,
  countTaskNodes,
  buildTaskTree,
  calcFeatureProgress,
  calcProgress,
  calcTaskProgressRates,
  collectProgressBasis,
  collectParentIds,
  countLeafStatuses,
  flattenTaskTree,
  canAddChild,
  moveOptionsFor,
  statusOptionsFor,
  summarizeProgress,
} from "@/lib/task-tree";
import type { FlatTask, Task, TaskStatus } from "@/lib/domains/task";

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

describe("summarizeProgress (Dashboard 지표)", () => {
  const tree = buildTaskTree([
    task("t1", null, "IN_PROGRESS"),
    task("t1-1", "t1", "DONE"),
    task("t1-2", "t1", "NOT_STARTED"),
    task("t2", null, "DONE"),
  ]);

  it("서버 진행률이 없으면 트리에서 같은 규칙으로 산출한다", () => {
    expect(summarizeProgress(tree, null)).toEqual({
      projectProgress: 67,
      statusCounts: { NOT_STARTED: 1, IN_PROGRESS: 0, DONE: 2 },
      featureProgress: [
        { id: "t1", label: "t1", percentage: 50 },
        { id: "t2", label: "t2", percentage: 100 },
      ],
    });
  });

  it("서버 진행률이 있으면 세 지표를 모두 서버 값으로 쓰고, 기능 이름은 트리에서 가져온다", () => {
    // 트리와 다른 값을 넣어 서버 값이 쓰였는지 확인한다(조회 사이에 다른 팀원이 상태를 바꾼 경우).
    const result = summarizeProgress(tree, {
      projectProgress: 100,
      leafCounts: { notStarted: 0, inProgress: 0, done: 3 },
      tasks: [
        { taskId: "t1", progressRate: 100 },
        { taskId: "t2", progressRate: 100 },
      ],
    });
    expect(result.projectProgress).toBe(100);
    expect(result.statusCounts).toEqual({ NOT_STARTED: 0, IN_PROGRESS: 0, DONE: 3 });
    expect(result.featureProgress).toEqual([
      { id: "t1", label: "t1", percentage: 100 },
      { id: "t2", label: "t2", percentage: 100 },
    ]);
  });

  it("서버 응답에 없는 Task(조회 사이에 추가됨)는 트리 값을 쓴다", () => {
    const result = summarizeProgress(tree, {
      projectProgress: 67,
      leafCounts: { notStarted: 1, inProgress: 0, done: 2 },
      tasks: [{ taskId: "t1", progressRate: 50 }],
    });
    expect(result.featureProgress[1]).toEqual({ id: "t2", label: "t2", percentage: 100 });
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

describe("moveOptionsFor (상위 Task 변경 선택지)", () => {
  // a ─ a1 ─ a1x
  // b ─ b1 ─ b2 ─ b3 ─ b4   (b4가 5단계)
  const tree = buildTaskTree([
    task("a", null),
    task("a1", "a"),
    task("a1x", "a1"),
    task("b", null),
    task("b1", "b"),
    task("b2", "b1"),
    task("b3", "b2"),
    task("b4", "b3"),
  ]);
  const find = (id: string) => flattenTaskTree(tree).find((t) => t.id === id)!;
  const node = (id: string) => {
    const visit = (nodes: typeof tree): (typeof tree)[number] | undefined => {
      for (const n of nodes) {
        if (n.id === id) return n;
        const found = visit(n.children);
        if (found) return found;
      }
    };
    return visit(tree)!;
  };

  it("자기 자신과 자기 하위 Task는 선택지에 없다 (순환 이동 방지)", () => {
    const ids = moveOptionsFor(tree, node("a")).map((o) => o.parentId);
    expect(ids).not.toContain("a");
    expect(ids).not.toContain("a1");
    expect(ids).not.toContain("a1x");
  });

  it("맨 앞에 최상위 선택지가 있고, 현재 상위 Task를 표시한다", () => {
    const options = moveOptionsFor(tree, node("a1"));
    expect(options[0]).toMatchObject({ parentId: null, depth: 0 });
    expect(options.find((o) => o.current)?.parentId).toBe("a");
    expect(find("a1").parentId).toBe("a");
  });

  it("옮기면 5단계를 넘는 위치는 이유와 함께 막는다", () => {
    // a1(높이 2)을 b3(4단계) 밑에 두면 a1x가 6단계가 된다. b2(3단계) 밑은 5단계라 가능.
    const options = moveOptionsFor(tree, node("a1"));
    expect(options.find((o) => o.parentId === "b3")?.disabledReason).toBe(
      "옮기면 6단계가 돼요 (최대 5단계)"
    );
    expect(options.find((o) => o.parentId === "b2")?.disabledReason).toBeUndefined();
  });

  it("트리 순서대로 깊이와 함께 나열한다", () => {
    const options = moveOptionsFor(tree, node("a1x"));
    expect(options.map((o) => `${o.parentId}:${o.depth}`)).toEqual([
      "null:0",
      "a:1",
      "a1:2",
      "b:1",
      "b1:2",
      "b2:3",
      "b3:4",
      "b4:5",
    ]);
    // 리프(높이 1)도 5단계 Task 밑에 두면 6단계라 막힌다.
    expect(options.find((o) => o.parentId === "b4")?.disabledReason).toBeDefined();
  });
});

describe("canAddChild (하위 Task 추가 가능 깊이)", () => {
  it("5단계 Task 밑에는 더 추가할 수 없다", () => {
    expect(canAddChild(4)).toBe(true); // 4단계 → 하위는 5단계
    expect(canAddChild(5)).toBe(false);
  });
});

describe("collectProgressBasis", () => {
  function node(id: string, status: TaskStatus, children: Task[] = []): Task {
    return {
      id,
      projectId: "p1",
      parentId: null,
      title: id,
      status,
      progressRate: 0,
      assignee: null,
      createdAt: "2026-10-01T00:00:00.000Z",
      updatedAt: "2026-10-01T00:00:00.000Z",
      children,
    };
  }

  it("기능마다 리프만 세고, 리프에는 기능 아래 상위 Task 경로를 붙인다", () => {
    const tree = [
      node("인증", "IN_PROGRESS", [
        node("로그인", "IN_PROGRESS", [node("화면", "DONE"), node("API", "NOT_STARTED")]),
        node("로그아웃", "DONE"),
      ]),
      node("문서", "DONE"),
    ];
    const [auth, docs] = collectProgressBasis(tree);

    expect(auth).toMatchObject({ title: "인증", done: 2, total: 3 });
    expect(auth.leaves.map((l) => [l.title, l.path])).toEqual([
      ["화면", ["로그인"]],
      ["API", ["로그인"]],
      ["로그아웃", []],
    ]);
    // 하위가 없는 최상위 Task는 자기 자신이 리프다
    expect(docs).toMatchObject({ done: 1, total: 1 });
    // 합계는 전체 진행률 계산과 같다
    const done = auth.done + docs.done;
    const total = auth.total + docs.total;
    expect(Math.round((done / total) * 100)).toBe(calcProgress(tree));
  });
});
