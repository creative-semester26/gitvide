import { describe, expect, it } from "vitest";
import type { RepositoryDraftIssue, RepositoryTaskDraftNode } from "@/lib/domains/github";
import {
  countDescendants,
  countInvalidTitles,
  countNodes,
  draftTitleError,
  focusTargetAfterRemove,
  hasInvalidTitle,
  linkedIssueNumbers,
  removeNode,
  renameNode,
  toEditable,
  toRequest,
  unlinkedIssues,
  unlinkIssue,
} from "@/lib/repository-draft";

const draft: RepositoryTaskDraftNode[] = [
  {
    title: " 문서 구조 정리 ",
    issueNumbers: [3],
    children: [
      { title: "검색 기능", issueNumbers: [5], children: [] },
      { title: "용어집", issueNumbers: [], children: [] },
    ],
  },
  { title: "배포 자동화", issueNumbers: [8], children: [] },
];

const issues: RepositoryDraftIssue[] = [9, 8, 5, 3].map((number) => ({
  number,
  title: `Issue ${number}`,
  htmlUrl: `https://github.com/o/r/issues/${number}`,
  labels: [],
  mapped: number !== 9,
}));

describe("repository-draft", () => {
  it("편집용으로 바꿨다가 요청으로 되돌리면 원본과 같다(제목만 trim)", () => {
    const back = toRequest(toEditable(draft));
    expect(back[0].title).toBe("문서 구조 정리");
    expect(back[0].children).toEqual(draft[0].children);
    expect(back[1]).toEqual(draft[1]);
    expect(back[0]).not.toHaveProperty("key");
  });

  it("key는 위치 기반으로 겹치지 않는다", () => {
    const nodes = toEditable(draft);
    expect(nodes.map((n) => n.key)).toEqual(["0", "1"]);
    expect(nodes[0].children.map((n) => n.key)).toEqual(["0.0", "0.1"]);
  });

  it("하위가 있는 Task를 지우면 하위까지 빠지고 그 Issue는 연결 안 된 Issue가 된다", () => {
    const nodes = toEditable(draft);
    expect(countNodes(nodes)).toBe(4);
    expect(countDescendants(nodes[0])).toBe(2);

    const next = removeNode(nodes, "0");

    expect(countNodes(next)).toBe(1);
    expect(unlinkedIssues(issues, next).map((i) => i.number)).toEqual([9, 5, 3]);
    expect(countNodes(nodes)).toBe(4);
  });

  it("하위 Task 하나만 지울 수도 있다", () => {
    const next = removeNode(toEditable(draft), "0.0");
    expect(next[0].children.map((n) => n.title)).toEqual(["용어집"]);
  });

  it("Issue 연결을 빼면 그 번호만 연결 안 된 Issue로 간다", () => {
    const next = unlinkIssue(toEditable(draft), "0.0", 5);
    expect(next[0].children[0].issueNumbers).toEqual([]);
    expect(next[0].issueNumbers).toEqual([3]);
    expect(unlinkedIssues(issues, next).map((i) => i.number)).toEqual([9, 5]);
    expect([...linkedIssueNumbers(next)].sort()).toEqual([3, 8]);
  });

  it("제목 바꾸기는 대상만 바꾸고 원본은 그대로 둔다", () => {
    const nodes = toEditable(draft);
    const next = renameNode(nodes, "0.1", "용어집 페이지");
    expect(next[0].children[1].title).toBe("용어집 페이지");
    expect(next[1]).toBe(nodes[1]);
    expect(nodes[0].children[1].title).toBe("용어집");
  });

  it("제목 검사: 비었거나 200자를 넘으면 문구, 아니면 null", () => {
    expect(draftTitleError("   ")).toBe("제목을 입력해 주세요");
    expect(draftTitleError("a".repeat(201))).toBe("200자 이하로 써 주세요");
    expect(draftTitleError(` ${"a".repeat(200)} `)).toBeNull();
    expect(draftTitleError(" ok ")).toBeNull();
  });

  it("손자 Task 제목이 비어도 잘못된 제목으로 본다", () => {
    const nodes = renameNode(toEditable(draft), "0.0", " ");
    expect(hasInvalidTitle(nodes)).toBe(true);
    expect(hasInvalidTitle(toEditable(draft))).toBe(false);
  });

  it("지운 뒤 포커스는 다음 형제 → 이전 형제 → 부모 순으로 옮긴다", () => {
    const nodes = toEditable(draft);
    expect(focusTargetAfterRemove(nodes, "0.0")).toBe("0.1");
    expect(focusTargetAfterRemove(nodes, "0.1")).toBe("0.0");
    expect(focusTargetAfterRemove(nodes, "1")).toBe("0");
    expect(focusTargetAfterRemove(nodes, "0")).toBe("1");
    const onlyChild = removeNode(nodes, "0.1");
    expect(focusTargetAfterRemove(onlyChild, "0.0")).toBe("0");
    expect(focusTargetAfterRemove(removeNode(nodes, "1"), "0")).toBeNull();
  });

  it("잘못된 제목 수를 손자까지 센다", () => {
    const nodes = renameNode(renameNode(toEditable(draft), "0.0", " "), "1", "");
    expect(countInvalidTitles(nodes)).toBe(2);
    expect(countInvalidTitles(toEditable(draft))).toBe(0);
  });
});
