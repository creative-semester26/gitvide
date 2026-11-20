import type { RepositoryDraftIssue, RepositoryTaskDraftNode } from "@/lib/domains/github";

/**
 * 레포 분해 확인 화면에서 AI 초안을 다듬는 순수 함수(설계: frontend/docs/specs/2026-11-14-member-d-precomplete-design.md).
 * 화면이 할 수 있는 수정은 제목 고치기·Task 지우기(하위 포함)·Issue 연결 빼기 세 가지다.
 * 모든 함수는 입력을 바꾸지 않고 새 배열을 돌려준다.
 */

/** 서버 초안 노드에 화면용 key를 붙인 것. key는 위치 기반("0", "0.1")이며 초안마다 새로 만든다. */
export type EditableDraftNode = {
  key: string;
  title: string;
  issueNumbers: number[];
  children: EditableDraftNode[];
};

/** 서버의 Task 제목 한도(Task 생성 API와 같음) */
export const DRAFT_TITLE_MAX = 200;

export function toEditable(nodes: RepositoryTaskDraftNode[], prefix = ""): EditableDraftNode[] {
  return nodes.map((node, index) => {
    const key = prefix ? `${prefix}.${index}` : String(index);
    return {
      key,
      title: node.title,
      issueNumbers: [...node.issueNumbers],
      children: toEditable(node.children, key),
    };
  });
}

/** 저장 요청 본문의 tasks. 제목 앞뒤 공백은 지운다(서버도 지우고 저장한다). */
export function toRequest(nodes: EditableDraftNode[]): RepositoryTaskDraftNode[] {
  return nodes.map((node) => ({
    title: node.title.trim(),
    issueNumbers: [...node.issueNumbers],
    children: toRequest(node.children),
  }));
}

/** key가 가리키는 노드만 바꾼다. 바뀌지 않은 가지는 원래 객체를 그대로 쓴다. */
function mapNode(
  nodes: EditableDraftNode[],
  key: string,
  update: (node: EditableDraftNode) => EditableDraftNode
): EditableDraftNode[] {
  return nodes.map((node) => {
    if (node.key === key) return update(node);
    if (!key.startsWith(`${node.key}.`)) return node;
    return { ...node, children: mapNode(node.children, key, update) };
  });
}

export function renameNode(
  nodes: EditableDraftNode[],
  key: string,
  title: string
): EditableDraftNode[] {
  return mapNode(nodes, key, (node) => ({ ...node, title }));
}

export function unlinkIssue(
  nodes: EditableDraftNode[],
  key: string,
  issueNumber: number
): EditableDraftNode[] {
  return mapNode(nodes, key, (node) => ({
    ...node,
    issueNumbers: node.issueNumbers.filter((n) => n !== issueNumber),
  }));
}

/** 하위까지 함께 지운다. 거기 붙은 Issue는 트리에서 빠지므로 unlinkedIssues에 나타난다. */
export function removeNode(nodes: EditableDraftNode[], key: string): EditableDraftNode[] {
  return nodes
    .filter((node) => node.key !== key)
    .map((node) =>
      key.startsWith(`${node.key}.`)
        ? { ...node, children: removeNode(node.children, key) }
        : node
    );
}

export function countNodes(nodes: EditableDraftNode[]): number {
  return nodes.reduce((sum, node) => sum + 1 + countNodes(node.children), 0);
}

export function countDescendants(node: EditableDraftNode): number {
  return countNodes(node.children);
}

export function linkedIssueNumbers(nodes: EditableDraftNode[]): Set<number> {
  const result = new Set<number>();
  const walk = (list: EditableDraftNode[]) =>
    list.forEach((node) => {
      node.issueNumbers.forEach((n) => result.add(n));
      walk(node.children);
    });
  walk(nodes);
  return result;
}

/** 트리 어디에도 연결되지 않은 Issue. 초안 응답의 issues 순서(최근 생성순)를 따른다. */
export function unlinkedIssues(
  issues: RepositoryDraftIssue[],
  nodes: EditableDraftNode[]
): RepositoryDraftIssue[] {
  const linked = linkedIssueNumbers(nodes);
  return issues.filter((issue) => !linked.has(issue.number));
}

export function draftTitleError(title: string): string | null {
  const trimmed = title.trim();
  if (trimmed.length === 0) return "제목을 입력해 주세요";
  if (trimmed.length > DRAFT_TITLE_MAX) return `${DRAFT_TITLE_MAX}자 이하로 써 주세요`;
  return null;
}

export function hasInvalidTitle(nodes: EditableDraftNode[]): boolean {
  return nodes.some((node) => draftTitleError(node.title) !== null || hasInvalidTitle(node.children));
}

/** 저장 버튼 옆에 "n곳"으로 알릴 잘못된 제목 수 */
export function countInvalidTitles(nodes: EditableDraftNode[]): number {
  return nodes.reduce(
    (sum, node) =>
      sum + (draftTitleError(node.title) !== null ? 1 : 0) + countInvalidTitles(node.children),
    0
  );
}

/**
 * key를 지운 뒤 키보드 포커스를 둘 노드(지우기 전 트리 기준). 다음 형제 → 이전 형제 → 부모 순이고,
 * 남는 노드가 없으면 null. 누르던 버튼이 사라져 포커스가 페이지 맨 위로 튀지 않게 한다(WCAG 2.4.3).
 */
export function focusTargetAfterRemove(nodes: EditableDraftNode[], key: string): string | null {
  const find = (list: EditableDraftNode[], parentKey: string | null): string | null | undefined => {
    const index = list.findIndex((node) => node.key === key);
    if (index !== -1) {
      return list[index + 1]?.key ?? list[index - 1]?.key ?? parentKey;
    }
    for (const node of list) {
      if (key.startsWith(`${node.key}.`)) return find(node.children, node.key);
    }
    return undefined;
  };
  return find(nodes, null) ?? null;
}
