import { mockProjects, type Project } from "@/lib/domains/project";
import {
  ALLOWED_STATUS_TRANSITIONS,
  mockFlatTasks,
  type FlatTask,
  type Task,
  type TaskStatus,
  type TaskStatusChange,
  type TaskStatusUpdateResult,
} from "@/lib/domains/task";
import { mockMembers, type Member } from "@/lib/domains/member";
import {
  isSameRepository,
  mockDocsSiteIssues,
  mockIssues,
  mockRepositoryTaskDraftTree,
  type RepositoryDocumentList,
  mockPulls,
  mockRepositories,
  mockTaskGithubLinks,
  type GithubItem,
  type AppliedDraftNode,
  type AppliedRepositoryTaskDraft,
  type GithubItemType,
  type LinkSuggestion,
  type RepositoryTaskDraft,
  type RepositoryTaskDraftNode,
  type MockGithubItem,
  type Repository,
  type TaskGithubLink,
} from "@/lib/domains/github";
import {
  buildTaskTree,
  calcProgress,
  calcTaskProgressRates,
  countLeafStatuses,
  MAX_TASK_TREE_DEPTH,
} from "@/lib/task-tree";
import type { ProjectProgress, StalledTasks } from "@/lib/services/project";

/**
 * MSW 핸들러가 읽고 쓰는 인메모리 "DB". 페이지를 이동해도 핸들러는 항상 이 모듈을
 * 다시 import하므로(모듈 캐시) 브라우저 세션 동안은 상태가 유지된다.
 * 새로고침하면 초기 mock 데이터로 리셋된다 — 데모/개발 환경이므로 의도된 동작.
 *
 * 모든 도메인 타입은 src/lib/domains/*.ts의 것을 그대로 재사용한다. 응답 형태가
 * 백엔드와 확정되면(docs/api/api-requirements-frontend.md) 이 파일과 handlers.ts만
 * 고치면 되도록, 컴포넌트는 항상 handlers.ts가 내려주는 JSON만 알면 된다.
 */

// mock 배열은 여러 프로젝트/컴포넌트가 공유하는 참조이므로, DB는 항상 깊은 복제로 시작해
// 원본 mock 상수를 변경하지 않는다.
function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

let projects: Project[] = clone(mockProjects);

// Discord 웹훅 주소는 서버처럼 비밀 값이라 프로젝트 객체(응답) 밖에 둔다. 프로젝트에는 설정 여부만 남긴다.
const webhookByProject = new Map<string, string>();

// task는 프로젝트마다 독립적이어야 하지만, 현재 화면은 전부 프로젝트 "1"(GitVide) 기준
// mock만 가지고 있다. 그 외 프로젝트 id로 접근하면 빈 배열로 시작한다.
const tasksByProject = new Map<string, FlatTask[]>([["1", clone(mockFlatTasks)]]);

const members: Member[] = clone(mockMembers);

/**
 * 팀원 초대(POST /projects/:projectId/members)로 늘어난 멤버. 목업 기본 4인 팀은 모든 프로젝트가
 * 공유하므로, 초대한 사람만 프로젝트별로 따로 둔다.
 */
const invitedMembersByProject = new Map<string, Member[]>();

/**
 * GitVide에 가입했지만 기본 팀에 없는 사용자. 서버는 가입 사용자만 GitHub 아이디로 찾을 수 있으므로
 * 이 목록에 없는 아이디는 USER_NOT_FOUND다.
 */
const MOCK_SIGNED_UP_USERS: Array<Member["user"]> = [
  { id: "u-invite-1", githubId: "9001", githubLogin: "new-teammate", name: "새 팀원", profileUrl: null },
  { id: "u-invite-2", githubId: "9002", githubLogin: "design-lead", name: "디자인 리드", profileUrl: null },
];

let repositories: Repository[] = clone(mockRepositories);

// 연결 상태는 서버처럼 프로젝트의 repositoryFullName 하나로만 관리한다(별도 연결 테이블 없음).
// Issue/PR은 프로젝트 "1"(GitVide)에만 있다.
const issuesByProject = new Map<string, MockGithubItem[]>([
  ["1", clone(mockIssues)],
  ["4", clone(mockDocsSiteIssues)],
]);
const pullsByProject = new Map<string, MockGithubItem[]>([["1", clone(mockPulls)]]);
const linksByProject = new Map<string, TaskGithubLink[]>([
  ["1", clone(mockTaskGithubLinks)],
]);

/**
 * 매핑 자동 추천 목업(팀원 D 제안 계약, docs/handoff/2026-11-link-suggestions-proposal.md).
 * PR #38은 팀원이 브랜치 이름으로 표기한 새 PR이라 기존 PR 목록에는 없고, 수락하면 목록에 넣는다.
 * PR #27은 외부 기여자가 포크에서 본문으로 표기한 뒤 닫은 PR(보안 검토가 짚은 경우)이다.
 * PR #41은 Task 표기 없이 제목 내용이 비슷해 찾은 PR(12회차 B, CONTENT)이다.
 */
const mockLinkSuggestions: { suggestion: LinkSuggestion; pull: MockGithubItem }[] = [
  {
    suggestion: {
      id: "ls1",
      itemType: "pr",
      githubItemNumber: 38,
      title: "Issue/PR 매핑 추천 카드",
      htmlUrl: "https://github.com/creative-semester26/front/pull/38",
      author: "yujin-choi",
      authorAssociation: "MEMBER",
      headRepoIsFork: false,
      branch: "task/t4-2-mapping-suggestions",
      githubState: "OPEN",
      taskId: "t4-2",
      taskTitle: "Issue/PR 매핑 UI",
      reason: "BRANCH",
      matchedTerms: [],
    },
    pull: { number: 38, title: "Issue/PR 매핑 추천 카드", state: "OPEN", assignees: [] },
  },
  {
    suggestion: {
      id: "ls2",
      itemType: "pr",
      githubItemNumber: 27,
      title: "README 오타 수정",
      htmlUrl: "https://github.com/creative-semester26/front/pull/27",
      author: "outside-contributor",
      authorAssociation: "NONE",
      headRepoIsFork: true,
      branch: "patch-1",
      githubState: "CLOSED",
      taskId: "t2-3",
      taskTitle: "Issue/PR 상태 기반 진행률 계산",
      reason: "BODY",
      matchedTerms: [],
    },
    pull: { number: 27, title: "README 오타 수정", state: "CLOSED", assignees: [] },
  },
  // 12회차 B: Task 표기 없이 제목 내용으로 찾은 열린 PR(CONTENT). 근거 낱말을 함께 준다.
  {
    suggestion: {
      id: "ls3",
      itemType: "pr",
      githubItemNumber: 41,
      title: "feat(chart): 진행률 차트 컴포넌트 색 토큰 적용",
      htmlUrl: "https://github.com/creative-semester26/front/pull/41",
      author: "yujin-choi",
      authorAssociation: "MEMBER",
      headRepoIsFork: false,
      branch: "feature/chart-tokens",
      githubState: "OPEN",
      taskId: "t3-2",
      taskTitle: "진행률 차트 컴포넌트",
      reason: "CONTENT",
      matchedTerms: ["진행률", "차트"],
    },
    pull: { number: 41, title: "feat(chart): 진행률 차트 컴포넌트 색 토큰 적용", state: "OPEN", assignees: [] },
  },
];
const suggestionsByProject = new Map([["1", clone(mockLinkSuggestions)]]);

function ensureProjectTasks(projectId: string): FlatTask[] {
  if (!tasksByProject.has(projectId)) tasksByProject.set(projectId, []);
  return tasksByProject.get(projectId)!;
}

function ensure<T>(map: Map<string, T[]>, key: string): T[] {
  if (!map.has(key)) map.set(key, []);
  return map.get(key)!;
}

function recalcProjectProgress(projectId: string) {
  const project = projects.find((p) => p.id === projectId);
  if (!project) return;
  const tree = buildTaskTree(ensureProjectTasks(projectId));
  project.progress = calcProgress(tree);
}

/**
 * 서버 규칙 위반을 핸들러까지 올려 보내는 예외. 핸들러가 fail(code, message, status)로 바꾼다.
 * 문구는 팀원 A 서버의 메시지를 옮겼다(화면은 대부분 errorCode로 문구를 고른다).
 */
export class MockApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400
  ) {
    super(message);
  }
}

function now() {
  return new Date().toISOString();
}

function createId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * 서버(팀원 B)처럼 응답 시점에 담당자의 GitHub 계정을 프로젝트 멤버와 맞춰 userId를 붙인다.
 * 멤버가 아니면 null. itemType은 서버 응답에 없고 githubApi가 붙이므로 여기서는 넣지 않는다.
 */
function toServerItem(
  projectId: string,
  itemType: GithubItemType,
  item: MockGithubItem
): Omit<GithubItem, "itemType"> {
  const fullName = projects.find((p) => p.id === projectId)?.repositoryFullName ?? "";
  return {
    ...item,
    htmlUrl: `https://github.com/${fullName}/${itemType === "pr" ? "pull" : "issues"}/${item.number}`,
    assignees: item.assignees.map((account) => ({
      ...account,
      userId: members.find((m) => m.user.githubId === account.githubId)?.user.id ?? null,
    })),
  };
}

/** 링크가 가리키는 Issue/PR을 프로젝트 안에서 찾는다. */
function findItem(
  projectId: string,
  itemType: GithubItemType,
  number: number
): MockGithubItem | undefined {
  const pool =
    itemType === "issue"
      ? ensure(issuesByProject, projectId)
      : ensure(pullsByProject, projectId);
  return pool.find((item) => item.number === number);
}

function requireTask(projectId: string, taskId: string, code: string): FlatTask {
  const task = ensureProjectTasks(projectId).find((t) => t.id === taskId);
  if (task) return task;
  if (code === "TASK_PARENT_INVALID") {
    throw new MockApiError(code, "상위 Task를 찾을 수 없습니다.");
  }
  throw new MockApiError(code, "Task를 찾을 수 없습니다.", 404);
}

function requireTitle(title: string): string {
  const trimmed = title.trim();
  if (trimmed.length < 1 || trimmed.length > 200) {
    throw new MockApiError("VALIDATION_ERROR", "Task 제목은 1~200자로 입력해 주세요.");
  }
  return trimmed;
}

/** 담당자는 프로젝트 멤버의 사용자 id만 받는다. null·undefined는 담당자 없음. */
function resolveAssignee(userId: string | null | undefined): FlatTask["assignee"] {
  if (!userId) return null;
  const member = members.find((m) => m.user.id === userId);
  if (!member) {
    throw new MockApiError(
      "TASK_ASSIGNEE_NOT_MEMBER",
      "프로젝트 멤버만 담당자로 지정할 수 있습니다."
    );
  }
  const { id, githubLogin, name, profileUrl } = member.user;
  return { id, githubLogin, name, profileUrl };
}

function treeTooDeep() {
  return new MockApiError(
    "TASK_TREE_TOO_DEEP",
    `Task Tree는 최대 ${MAX_TASK_TREE_DEPTH}단계까지만 만들 수 있습니다.`
  );
}

/** 최상위 Task가 1단계다. */
function depthOf(projectId: string, taskId: string): number {
  const list = ensureProjectTasks(projectId);
  let depth = 0;
  let current = list.find((t) => t.id === taskId);
  while (current) {
    depth += 1;
    const parentId = current.parentId;
    current = parentId ? list.find((t) => t.id === parentId) : undefined;
  }
  return depth;
}

function collectSubtreeIds(projectId: string, rootId: string): Set<string> {
  const ids = new Set([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const t of ensureProjectTasks(projectId)) {
      if (t.parentId && ids.has(t.parentId) && !ids.has(t.id)) {
        ids.add(t.id);
        changed = true;
      }
    }
  }
  return ids;
}

/** 서브트리 높이. 리프면 1. */
function subtreeHeight(projectId: string, rootId: string): number {
  const children = ensureProjectTasks(projectId).filter((t) => t.parentId === rootId);
  return 1 + Math.max(0, ...children.map((child) => subtreeHeight(projectId, child.id)));
}

/** 자기 자신·자기 하위로의 이동(순환)과 이동 후 깊이 초과를 막는다. */
function validateNewParent(projectId: string, taskId: string, parentId: string | null) {
  if (!parentId) return;
  requireTask(projectId, parentId, "TASK_PARENT_INVALID");
  if (collectSubtreeIds(projectId, taskId).has(parentId)) {
    throw new MockApiError(
      "TASK_PARENT_INVALID",
      "자기 자신이나 하위 Task 밑으로 옮길 수 없습니다."
    );
  }
  if (depthOf(projectId, parentId) + subtreeHeight(projectId, taskId) > MAX_TASK_TREE_DEPTH) {
    throw treeTooDeep();
  }
}

/**
 * 하위 Task의 상태가 정해진 뒤 부모 쪽으로 올라가며 상태를 맞춘다(서버 syncAncestorStatuses).
 * - 하위에 시작된 일이 생기면 NOT_STARTED 부모는 IN_PROGRESS
 * - 하위에 완료되지 않은 일이 생기면 DONE 부모는 IN_PROGRESS로 다시 열림
 * 하위가 모두 끝나도 부모를 자동으로 DONE 처리하지 않는다. 바뀐 상위 목록을 가까운 부모부터 돌려준다.
 */
function syncAncestorStatuses(
  projectId: string,
  parentId: string | null,
  childStatus: TaskStatus
): TaskStatusChange[] {
  const changed: TaskStatusChange[] = [];
  let currentId = parentId;
  let status = childStatus;
  while (currentId) {
    const parent = ensureProjectTasks(projectId).find((t) => t.id === currentId);
    if (!parent) break;
    const shouldStart = parent.status === "NOT_STARTED" && status !== "NOT_STARTED";
    const shouldReopen = parent.status === "DONE" && status !== "DONE";
    if (!shouldStart && !shouldReopen) break;
    parent.status = "IN_PROGRESS";
    parent.updatedAt = now();
    changed.push({ id: parent.id, status: "IN_PROGRESS" });
    currentId = parent.parentId;
    status = "IN_PROGRESS";
  }
  return changed;
}


/** 저장소 기반 초안 저장 한도(docs/api/api-github.md "초안 저장", Task 생성 API와 같은 한도) */
const MAX_DRAFT_TASKS = 80;

function requireLinkedRepository(projectId: string): string {
  const fullName = db.projects.get(projectId)?.repositoryFullName;
  if (!fullName) throw new MockApiError("NOT_FOUND", "연동된 저장소가 없습니다.", 404);
  return fullName;
}

/** 목업 프로젝트 4(docs-site)의 .md·.txt 문서 */
const MOCK_DOCS_SITE_DOCUMENTS = [
  { path: "docs/plan.md", size: 1530 },
  { path: "CONTRIBUTING.md", size: 2048 },
  { path: "docs/guide/setup.md", size: 900 },
  { path: "notes/meeting.txt", size: 400 },
];

/** 서버 draft-request.ts 검증의 축소판: 배열·문자열·중복 제거 후 3개 이하 */
export function validateDocumentPaths(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    throw new MockApiError("VALIDATION_ERROR", "documentPaths는 문서 경로 문자열 배열이어야 합니다.");
  }
  if (value.some((item) => typeof item !== "string")) {
    throw new MockApiError("VALIDATION_ERROR", "documentPaths에는 문서 경로 문자열만 넣을 수 있습니다.");
  }
  const unique = [...new Set(value as string[])];
  if (unique.length > 3) {
    throw new MockApiError("VALIDATION_ERROR", "분석에 추가할 문서는 최대 3개까지 고를 수 있습니다.");
  }
  return unique;
}

/** 목업 README 경로. 서버는 README로 이미 읽은 파일을 DUPLICATE_README로 건너뛴다 */
const MOCK_README_PATH = "README.md";

function draftDocuments(projectId: string, repositoryFullName: string, paths: string[]) {
  const known = new Set(db.github.repositoryDocuments(projectId).files.map((f) => f.path));
  const skipReason = (path: string) =>
    path === MOCK_README_PATH ? "DUPLICATE_README" : known.has(path) ? null : "NOT_FOUND";
  return {
    documents: paths
      .filter((path) => skipReason(path) === null)
      .map((path) => ({
        path,
        htmlUrl: `https://github.com/${repositoryFullName}/blob/main/${path}`,
        truncated: false,
      })),
    skippedDocuments: paths.flatMap((path) => {
      const reason = skipReason(path);
      return reason ? [{ path, reason }] : [];
    }),
  };
}

/**
 * 초안 저장 요청 검증. 서버처럼 고치지 않고 거부하며, DB를 건드리기 전에 모두 확인한다.
 * 위치는 `tasks[0].children[1].title`처럼 메시지에 넣는다.
 */
function validateDraftTree(tasks: unknown): RepositoryTaskDraftNode[] {
  if (!Array.isArray(tasks) || tasks.length === 0) {
    throw new MockApiError("VALIDATION_ERROR", "tasks는 1개 이상이어야 합니다.");
  }
  const seen = new Set<number>();
  let count = 0;
  const walk = (nodes: unknown[], path: string, depth: number) => {
    nodes.forEach((raw, index) => {
      const at = `${path}[${index}]`;
      const node = raw as Partial<RepositoryTaskDraftNode>;
      if (depth > MAX_TASK_TREE_DEPTH) throw treeTooDeep();
      count += 1;
      if (count > MAX_DRAFT_TASKS) {
        throw new MockApiError("VALIDATION_ERROR", `Task는 최대 ${MAX_DRAFT_TASKS}개까지 저장할 수 있습니다.`);
      }
      const title = typeof node.title === "string" ? node.title.trim() : "";
      if (title.length < 1 || title.length > 200) {
        throw new MockApiError("VALIDATION_ERROR", `${at}.title은 1~200자여야 합니다.`);
      }
      if (!Array.isArray(node.issueNumbers) || !Array.isArray(node.children)) {
        throw new MockApiError("VALIDATION_ERROR", `${at}의 issueNumbers·children은 배열이어야 합니다.`);
      }
      node.issueNumbers.forEach((n) => {
        if (!Number.isInteger(n) || n < 1 || seen.has(n)) {
          throw new MockApiError("VALIDATION_ERROR", `${at}.issueNumbers에 잘못되거나 중복된 번호가 있습니다.`);
        }
        seen.add(n);
      });
      walk(node.children, `${at}.children`, depth + 1);
    });
  };
  walk(tasks, "tasks", 1);
  return tasks as RepositoryTaskDraftNode[];
}

function issueNumbersOf(nodes: RepositoryTaskDraftNode[]): number[] {
  return nodes.flatMap((node) => [...node.issueNumbers, ...issueNumbersOf(node.children)]);
}

export const db = {
  projects: {
    // 서버처럼 taskCount는 저장하지 않고 조회할 때 Task 수로 붙인다(projects.service의 _count.tasks).
    list(): Project[] {
      return projects.map((p) => ({ ...p, taskCount: ensureProjectTasks(p.id).length }));
    },
    get(id: string): Project | undefined {
      const project = projects.find((p) => p.id === id);
      return project && { ...project, taskCount: ensureProjectTasks(id).length };
    },
    create(input: { name: string; description: string }): Project {
      const createdAt = now();
      // 서버처럼 만든 사람이 OWNER가 된다. 목업 팀(4인)을 그대로 공유하므로 인원은 팀 크기로 둔다.
      const project: Project = {
        id: createId("p"),
        ownerId: "u1",
        name: input.name,
        description: input.description || null,
        visibility: "PRIVATE",
        repositoryFullName: null,
        createdAt,
        updatedAt: createdAt,
        myRole: "OWNER",
        memberCount: members.length,
        progress: 0,
      };
      projects.push(project);
      ensureProjectTasks(project.id);
      return project;
    },
    update(
      id: string,
      patch: Partial<Pick<Project, "name" | "description" | "repositoryFullName" | "dueDate">>
    ): Project | undefined {
      const project = projects.find((p) => p.id === id);
      if (!project) return undefined;
      Object.assign(project, patch, { updatedAt: now() });
      return project;
    },
    /** 웹훅 주소를 저장하거나(null이면) 지우고, 프로젝트에는 설정 여부만 반영한다. */
    setDiscordWebhook(id: string, url: string | null) {
      const project = projects.find((p) => p.id === id);
      if (!project) return;
      if (url) webhookByProject.set(id, url);
      else webhookByProject.delete(id);
      project.discordWebhookConfigured = url !== null;
      project.updatedAt = now();
    },
    hasDiscordWebhook(id: string): boolean {
      return webhookByProject.has(id);
    },
    /** 프로젝트와 그에 딸린 Task·GitHub 연동 데이터를 함께 지운다. */
    remove(id: string): boolean {
      const index = projects.findIndex((p) => p.id === id);
      if (index === -1) return false;
      projects.splice(index, 1);
      tasksByProject.delete(id);
      issuesByProject.delete(id);
      pullsByProject.delete(id);
      linksByProject.delete(id);
      return true;
    },
    /**
     * GET /api/projects/{id}/progress 응답. 팀원 B의 8주차 구현과 같은 규칙이다
     * (리프만 집계, DONE만 완료, 상위 Task는 하위 리프 전체 중 완료 비율).
     */
    progress(projectId: string): ProjectProgress {
      const tree = buildTaskTree(ensureProjectTasks(projectId));
      const counts = countLeafStatuses(tree);
      return {
        projectProgress: calcProgress(tree),
        leafCounts: {
          total: counts.NOT_STARTED + counts.IN_PROGRESS + counts.DONE,
          notStarted: counts.NOT_STARTED,
          inProgress: counts.IN_PROGRESS,
          done: counts.DONE,
        },
        tasks: calcTaskProgressRates(tree),
      };
    },
    /**
     * GET /api/projects/{id}/stalled-tasks 의 목업. 서버(findStalledTasks)와 같이 진행 중 리프만 보고,
     * 연결이 없으면 NO_LINK, 있으면 3일 이상 활동이 없을 때 NO_RECENT_UPDATE다.
     * 목업 매핑에는 GitHub 활동 시각이 없어 Task의 updatedAt만 활동으로 본다.
     */
    stalledTasks(projectId: string, now = new Date()): StalledTasks {
      const STALLED_AFTER_DAYS = 3;
      const DAY_MS = 24 * 60 * 60 * 1000;
      const tasks = ensureProjectTasks(projectId);
      const parentIds = new Set(tasks.map((t) => t.parentId).filter(Boolean));
      const linkedIds = new Set(ensure(linksByProject, projectId).map((l) => l.taskId));
      const stalled: StalledTasks["tasks"] = [];
      for (const task of tasks) {
        if (task.status !== "IN_PROGRESS" || parentIds.has(task.id)) continue;
        const idleDays = Math.floor((now.getTime() - new Date(task.updatedAt).getTime()) / DAY_MS);
        if (!linkedIds.has(task.id)) {
          stalled.push({ id: task.id, title: task.title, reason: "NO_LINK", idleDays });
        } else if (idleDays >= STALLED_AFTER_DAYS) {
          stalled.push({ id: task.id, title: task.title, reason: "NO_RECENT_UPDATE", idleDays });
        }
      }
      return {
        stalledAfterDays: STALLED_AFTER_DAYS,
        tasks: stalled.sort((a, b) => b.idleDays - a.idleDays),
      };
    },
  },

  /**
   * Task 저장소. 팀원 A의 TasksService(backend src/tasks/tasks.service.ts, 5주차)와 같은 규칙으로
   * 동작하도록 옮겼다 — 목 API에서 통과한 화면이 실제 서버에서 처음 400/409를 만나지 않도록.
   */
  tasks: {
    listFlat(projectId: string): FlatTask[] {
      return ensureProjectTasks(projectId);
    },
    /** GET /projects/:projectId/tasks 응답. 서버처럼 생성 순서대로 트리로 조립한다. */
    tree(projectId: string): Task[] {
      return buildTaskTree(ensureProjectTasks(projectId));
    },
    get(projectId: string, taskId: string): FlatTask | undefined {
      return ensureProjectTasks(projectId).find((t) => t.id === taskId);
    },
    /** 프로젝트를 모르는 상태에서 taskId만으로 찾는다(POST /api/tasks/{id}/... 용). */
    findProjectByTask(taskId: string): string | undefined {
      for (const [projectId, list] of tasksByProject) {
        if (list.some((t) => t.id === taskId)) return projectId;
      }
      return undefined;
    },
    create(
      projectId: string,
      input: { title: string; parentId?: string | null; assigneeId?: string | null }
    ): FlatTask {
      const title = requireTitle(input.title);
      const parentId = input.parentId ?? null;
      const assignee = resolveAssignee(input.assigneeId);
      if (parentId) {
        requireTask(projectId, parentId, "TASK_PARENT_INVALID");
        if (depthOf(projectId, parentId) + 1 > MAX_TASK_TREE_DEPTH) throw treeTooDeep();
      }
      const createdAt = now();
      const task: FlatTask = {
        id: createId("t"),
        projectId,
        parentId,
        title,
        status: "NOT_STARTED",
        progressRate: 0,
        assignee,
        createdAt,
        updatedAt: createdAt,
      };
      ensureProjectTasks(projectId).push(task);
      // 완료된 Task 밑에 새 일이 생기면 그 상위 Task들은 더 이상 완료 상태가 아니다.
      syncAncestorStatuses(projectId, parentId, task.status);
      recalcProjectProgress(projectId);
      return task;
    },
    update(
      projectId: string,
      taskId: string,
      patch: { title?: string; parentId?: string | null; assigneeId?: string | null }
    ): FlatTask {
      if ("status" in patch) {
        throw new MockApiError(
          "VALIDATION_ERROR",
          "상태는 PATCH /projects/:projectId/tasks/:taskId/status로 변경해 주세요."
        );
      }
      const task = requireTask(projectId, taskId, "TASK_NOT_FOUND");
      if (!("title" in patch) && !("parentId" in patch) && !("assigneeId" in patch)) {
        throw new MockApiError("VALIDATION_ERROR", "수정할 Task 정보를 입력해 주세요.");
      }
      // 모든 검증을 통과한 뒤에 한 번에 반영한다(서버도 트랜잭션 안에서 한 번에 update).
      const title = "title" in patch ? requireTitle(patch.title ?? "") : task.title;
      const assignee = "assigneeId" in patch ? resolveAssignee(patch.assigneeId) : task.assignee;
      const parentId = "parentId" in patch ? patch.parentId ?? null : task.parentId;
      if (parentId !== task.parentId) validateNewParent(projectId, taskId, parentId);

      const moved = parentId !== task.parentId;
      Object.assign(task, { title, assignee, parentId, updatedAt: now() });
      if (moved) syncAncestorStatuses(projectId, parentId, task.status);
      recalcProjectProgress(projectId);
      return task;
    },
    updateStatus(
      projectId: string,
      taskId: string,
      status: TaskStatus
    ): TaskStatusUpdateResult {
      if (!(status in ALLOWED_STATUS_TRANSITIONS)) {
        throw new MockApiError("VALIDATION_ERROR", "올바른 Task 상태를 입력해 주세요.");
      }
      const task = requireTask(projectId, taskId, "TASK_NOT_FOUND");
      // 같은 상태로의 요청은 변경 없이 현재 값을 돌려준다(재시도에 안전).
      if (task.status === status) return { task, changedAncestors: [] };
      if (!ALLOWED_STATUS_TRANSITIONS[task.status].includes(status)) {
        throw new MockApiError(
          "TASK_INVALID_STATUS_TRANSITION",
          `${task.status}에서 ${status}(으)로 변경할 수 없습니다.`
        );
      }
      if (status === "DONE") {
        const unfinished = ensureProjectTasks(projectId).some(
          (t) => t.parentId === taskId && t.status !== "DONE"
        );
        if (unfinished) {
          throw new MockApiError(
            "TASK_CHILDREN_NOT_DONE",
            "완료되지 않은 하위 Task가 있습니다.",
            409
          );
        }
      }
      task.status = status;
      task.updatedAt = now();
      const changedAncestors = syncAncestorStatuses(projectId, task.parentId, status);
      recalcProjectProgress(projectId);
      return { task, changedAncestors };
    },
    /** 하위 Task까지 함께 지우고 지운 개수를 돌려준다(서버 응답 { id, deletedCount }). */
    remove(projectId: string, taskId: string): number {
      requireTask(projectId, taskId, "TASK_NOT_FOUND");
      const idsToRemove = collectSubtreeIds(projectId, taskId);
      tasksByProject.set(
        projectId,
        ensureProjectTasks(projectId).filter((t) => !idsToRemove.has(t.id))
      );
      // 서버처럼 매핑은 지우지 않고 taskId만 비워 프로젝트 단위 매핑으로 남긴다(docs/api/api-tasks.md).
      for (const link of ensure(linksByProject, projectId)) {
        if (link.taskId && idsToRemove.has(link.taskId)) link.taskId = null;
      }
      recalcProjectProgress(projectId);
      return idsToRemove.size;
    },
  },

  members: {
    /**
     * GET /projects/:projectId/members 응답. 실제 서버처럼 역할·공개 프로필만 준다.
     * 목업은 모든 프로젝트가 같은 4인 팀을 공유한다.
     */
    list(projectId?: string): Member[] {
      if (!projectId) return members;
      return [...members, ...(invitedMembersByProject.get(projectId) ?? [])];
    },
    /**
     * POST /projects/:projectId/members(팀원 A). 서버처럼 GitHub 아이디는 대소문자를 무시하고 찾는다.
     * 가입 사용자가 아니면 404 USER_NOT_FOUND, 이미 멤버면 409 PROJECT_MEMBER_ALREADY_EXISTS.
     */
    add(projectId: string, githubLogin: string, role: "ADMIN" | "MEMBER"): Member {
      const login = githubLogin.toLowerCase();
      const current = db.members.list(projectId);
      if (current.some((m) => m.user.githubLogin?.toLowerCase() === login)) {
        throw new MockApiError("PROJECT_MEMBER_ALREADY_EXISTS", "이미 프로젝트 멤버입니다.", 409);
      }
      const user = MOCK_SIGNED_UP_USERS.find((u) => u.githubLogin?.toLowerCase() === login);
      if (!user) {
        throw new MockApiError(
          "USER_NOT_FOUND",
          "해당 GitHub 아이디로 가입한 사용자를 찾을 수 없습니다.",
          404
        );
      }
      const member: Member = { id: createId("m"), role, createdAt: now(), user: clone(user) };
      ensure(invitedMembersByProject, projectId).push(member);
      const project = projects.find((p) => p.id === projectId);
      if (project) project.memberCount = db.members.list(projectId).length;
      return member;
    },
  },

  github: {
    listRepositories(): Repository[] {
      return repositories;
    },
    /** 요청자가 접근할 수 있는 저장소를 이름으로 찾는다(대소문자 무시). */
    findRepository(fullName: string): Repository | undefined {
      return repositories.find((repo) => isSameRepository(repo.fullName, fullName));
    },
    /** 연결은 프로젝트의 repositoryFullName을 GitHub 정식 이름으로 바꾸는 것이다. 기존 연결은 교체된다. */
    connectRepository(projectId: string, repo: Repository) {
      db.projects.update(projectId, { repositoryFullName: repo.fullName });
      return { projectId, repositoryFullName: repo.fullName, repository: repo };
    },
    listIssues(projectId: string): Omit<GithubItem, "itemType">[] {
      return ensure(issuesByProject, projectId).map((item) =>
        toServerItem(projectId, "issue", item)
      );
    },
    listPulls(projectId: string): Omit<GithubItem, "itemType">[] {
      return ensure(pullsByProject, projectId).map((item) =>
        toServerItem(projectId, "pr", item)
      );
    },
    findItem,
    listLinks(projectId: string): TaskGithubLink[] {
      return ensure(linksByProject, projectId);
    },
    listLinksByTask(projectId: string, taskId: string): TaskGithubLink[] {
      return ensure(linksByProject, projectId).filter(
        (link) => link.taskId === taskId
      );
    },
    findLink(
      projectId: string,
      itemType: GithubItemType,
      number: number
    ): TaskGithubLink | undefined {
      return ensure(linksByProject, projectId).find(
        (link) => link.itemType === itemType && link.githubItemNumber === number
      );
    },
    createLink(
      projectId: string,
      input: { taskId: string; itemType: GithubItemType; githubItemNumber: number }
    ): TaskGithubLink {
      const item = findItem(projectId, input.itemType, input.githubItemNumber)!;
      const link: TaskGithubLink = {
        id: createId("gl"),
        projectId,
        taskId: input.taskId,
        itemType: input.itemType,
        githubItemNumber: input.githubItemNumber,
        githubState: item.state,
        lastSyncedAt: new Date().toISOString(),
      };
      ensure(linksByProject, projectId).push(link);
      return link;
    },
    /**
     * GET /tasks/:taskId/github-issues/draft 의 기본 초안(팀원 A 10회차). 서버와 같은 절 순서:
     * 할 일 → 세부 작업(하위 Task) → 상위 작업 → 완료 조건 → 구분선 → `Task: <id>`.
     */
    issueDraft(projectId: string, taskId: string): { title: string; body: string } {
      const tasks = ensureProjectTasks(projectId);
      const task = tasks.find((t) => t.id === taskId)!;
      const children = tasks.filter((t) => t.parentId === taskId);
      const ancestors: string[] = [];
      for (let p = tasks.find((t) => t.id === task.parentId); p; p = tasks.find((t) => t.id === p!.parentId)) {
        ancestors.unshift(p.title);
      }
      const sections = [`## 할 일\n\n- ${task.title}`];
      if (children.length > 0) {
        sections.push(`## 세부 작업\n\n${children.map((c) => `- [ ] ${c.title}`).join("\n")}`);
      }
      if (ancestors.length > 0) sections.push(`## 상위 작업\n\n${ancestors.join(" › ")}`);
      sections.push("## 완료 조건\n\n- [ ] 기능이 동작하고 관련 테스트를 통과한다");
      return { title: task.title, body: `${sections.join("\n\n")}\n\n---\nTask: ${task.id}` };
    },
    /**
     * POST /tasks/:taskId/github-issues/ai-draft 의 목업(팀원 B 11회차). 실제로는 AI가 개요·할 일·완료 조건을
     * 쓰고, 세부 작업·상위 작업은 DB 값으로 채운다. 목업은 기본 초안 앞에 개요 한 절을 붙인다.
     */
    issueAiDraft(projectId: string, taskId: string) {
      const draft = db.github.issueDraft(projectId, taskId);
      return {
        title: `${draft.title} 구현`,
        body: `## 개요

${draft.title} 기능을 구현하고 동작을 확인한다.

${draft.body}`,
        source: { readmeIncluded: false, readmeTruncated: false },
      };
    },
    /** POST /tasks/:taskId/github-issues 의 목업: 다음 번호로 OPEN Issue를 만들고 그 Task에 매핑한다. */
    createIssue(
      projectId: string,
      taskId: string,
      input: { title: string; body: string }
    ): { issue: Omit<GithubItem, "itemType">; link: TaskGithubLink } {
      const issues = ensure(issuesByProject, projectId);
      const pulls = ensure(pullsByProject, projectId);
      // GitHub은 Issue와 PR이 번호를 함께 쓴다.
      const number = Math.max(0, ...issues.map((i) => i.number), ...pulls.map((p) => p.number)) + 1;
      const item: MockGithubItem = { number, title: input.title, state: "OPEN", assignees: [] };
      issues.unshift(item);
      const link = db.github.createLink(projectId, { taskId, itemType: "issue", githubItemNumber: number });
      return { issue: toServerItem(projectId, "issue", item), link };
    },
    /**
     * 초안에 함께 넘길 수 있는 저장소 문서(팀원 B 11회차, 협의 전 초안). 얕은 경로부터, 같은 깊이는 경로순.
     * 프로젝트 4만 문서가 있고, 그 밖의 연결 저장소는 빈 목록이다.
     */
    repositoryDocuments(projectId: string): RepositoryDocumentList {
      requireLinkedRepository(projectId);
      const files = projectId === "4" ? clone(MOCK_DOCS_SITE_DOCUMENTS) : [];
      const depth = (path: string) => path.split("/").length;
      files.sort((a, b) => depth(a.path) - depth(b.path) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
      return { files, truncated: false, omittedFileCount: 0 };
    },
    /**
     * 연결 저장소 문서로 프로젝트 제목·설명 초안(12회차 팀원 A). DB에 저장하지 않는다.
     * 서버처럼 문서 경로 형식을 먼저 검사하고, 목록에 없는 문서는 NOT_FOUND로 건너뛴다.
     * 목업 저장소는 모두 README가 있다고 보고, 저장소 이름으로 제목을 만든다.
     */
    descriptionDraft(projectId: string, documentPaths?: unknown) {
      const paths = validateDocumentPaths(documentPaths);
      const repositoryFullName = requireLinkedRepository(projectId);
      const repoName = repositoryFullName.split("/").pop() ?? repositoryFullName;
      const name = repoName.replace(/[-_.]+/g, " ").trim() || repoName;
      const { documents, skippedDocuments } = draftDocuments(projectId, repositoryFullName, paths);
      return {
        repositoryFullName,
        name,
        description:
          `${name}은(는) 소규모 개발팀이 함께 쓰는 웹 서비스예요. README에 적힌 목표를 바탕으로 정리했어요.\n` +
          "- GitHub 로그인과 팀 프로젝트 관리\n- 기능 단위 Task 분해와 진행 상황 추적\n- 팀원별 진행률 대시보드",
        readme: {
          path: MOCK_README_PATH,
          htmlUrl: `https://github.com/${repositoryFullName}#readme`,
          truncated: false,
        },
        documents,
        skippedDocuments,
      };
    },
    /**
     * 저장소 기반 Task Tree 초안(팀원 B 10주차, 협의 전 초안). DB에 저장하지 않는다.
     * 프로젝트 4는 고정 초안, 그 밖의 프로젝트는 열린 Issue를 한 Task로 묶은 초안을 돌려준다.
     * documentPaths(11회차)는 서버처럼 권한 확인보다 먼저 형식을 검사하고, 목록에 없는 문서는 NOT_FOUND로 건너뛴다.
     */
    repositoryTaskDraft(projectId: string, documentPaths?: unknown): RepositoryTaskDraft {
      const paths = validateDocumentPaths(documentPaths);
      const repositoryFullName = requireLinkedRepository(projectId);
      const open = db.github.listIssues(projectId).filter((issue) => issue.state === "OPEN");
      const tasks: RepositoryTaskDraftNode[] =
        projectId === "4"
          ? clone(mockRepositoryTaskDraftTree)
          : [{ title: "열린 Issue 정리", issueNumbers: open.map((i) => i.number), children: [] }];
      const used = new Set(issueNumbersOf(tasks));
      return {
        repositoryFullName,
        readme: { path: "README.md", htmlUrl: `https://github.com/${repositoryFullName}/blob/main/README.md` },
        tasks,
        issues: open.map((issue) => ({
          number: issue.number,
          title: issue.title,
          htmlUrl: issue.htmlUrl,
          labels: [],
          mapped: used.has(issue.number),
        })),
        source: {
          readmeIncluded: true,
          readmeTruncated: false,
          issueCount: open.length,
          omittedIssueCount: 0,
          truncatedIssueBodyCount: 0,
        },
        adjustments: {
          invalidIssueNumbers: [],
          duplicateIssueNumbers: [],
          emptyTitleCount: 0,
          truncatedTitleCount: 0,
          depthLimitedCount: 0,
          droppedTaskCount: 0,
        },
        ...(paths.length > 0 ? draftDocuments(projectId, repositoryFullName, paths) : {}),
      };
    },
    /** 초안 저장. 검증·사전 확인을 모두 마친 뒤에만 Task와 매핑을 만든다(서버의 한 트랜잭션과 같은 결과). */
    applyRepositoryTaskDraft(
      projectId: string,
      input: { repositoryFullName?: unknown; tasks?: unknown }
    ): AppliedRepositoryTaskDraft {
      const tasks = validateDraftTree(input.tasks);
      const linked = requireLinkedRepository(projectId);
      if (typeof input.repositoryFullName !== "string" || !input.repositoryFullName.trim()) {
        throw new MockApiError("VALIDATION_ERROR", "repositoryFullName은 필수입니다.");
      }
      if (!isSameRepository(input.repositoryFullName, linked)) {
        throw new MockApiError("REPOSITORY_MISMATCH", "초안을 만든 뒤 연결 저장소가 바뀌었습니다.", 409);
      }
      if (ensureProjectTasks(projectId).length > 0) {
        throw new MockApiError("TASK_TREE_NOT_EMPTY", "Task가 없는 프로젝트에서만 저장할 수 있습니다.", 409);
      }
      for (const number of issueNumbersOf(tasks)) {
        if (db.github.findLink(projectId, "issue", number)) {
          throw new MockApiError("LINK_ALREADY_EXISTS", `#${number}은 이미 매핑된 Issue입니다.`, 409);
        }
        if (!findItem(projectId, "issue", number)) {
          throw new MockApiError("GITHUB_ITEM_NOT_FOUND", `#${number} Issue를 찾을 수 없습니다.`, 404);
        }
      }
      let createdTaskCount = 0;
      let createdLinkCount = 0;
      const save = (nodes: RepositoryTaskDraftNode[], parentId: string | null): AppliedDraftNode[] =>
        nodes.map((node) => {
          const task = db.tasks.create(projectId, { title: node.title, parentId });
          createdTaskCount += 1;
          node.issueNumbers.forEach((githubItemNumber) => {
            db.github.createLink(projectId, { taskId: task.id, itemType: "issue", githubItemNumber });
            createdLinkCount += 1;
          });
          return {
            id: task.id,
            title: task.title,
            issueNumbers: [...node.issueNumbers],
            children: save(node.children, task.id),
          };
        });
      const saved = save(tasks, null);
      return { createdTaskCount, createdLinkCount, tasks: saved };
    },
    /** 매핑 자동 추천 목록. 그 사이 같은 PR이 매핑됐으면 넣지 않는다. */
    listSuggestions(projectId: string): LinkSuggestion[] {
      return ensure(suggestionsByProject, projectId)
        .filter(({ suggestion }) => !db.github.findLink(projectId, "pr", suggestion.githubItemNumber))
        .map(({ suggestion }) => suggestion);
    },
    /**
     * 추천 처리. accept면 매핑을 만들고, 이미 같은 PR이 매핑돼 있으면 409를 던진다.
     * 어느 쪽이든 추천은 목록에서 빠진다. 없는 추천이면 404.
     */
    resolveSuggestion(
      projectId: string,
      suggestionId: string,
      action: "accept" | "dismiss"
    ): TaskGithubLink | null {
      const list = ensure(suggestionsByProject, projectId);
      const index = list.findIndex(({ suggestion }) => suggestion.id === suggestionId);
      if (index === -1) throw new MockApiError("NOT_FOUND", "추천을 찾을 수 없습니다.", 404);
      const [{ suggestion, pull }] = list.splice(index, 1);
      if (action === "dismiss") return null;
      if (db.github.findLink(projectId, "pr", suggestion.githubItemNumber)) {
        throw new MockApiError("LINK_ALREADY_EXISTS", "이미 매핑된 PR이에요", 409);
      }
      const pulls = ensure(pullsByProject, projectId);
      if (!pulls.some((p) => p.number === pull.number)) pulls.unshift(clone(pull));
      return db.github.createLink(projectId, {
        taskId: suggestion.taskId,
        itemType: "pr",
        githubItemNumber: suggestion.githubItemNumber,
      });
    },
    removeLink(projectId: string, linkId: string): boolean {
      const links = ensure(linksByProject, projectId);
      const index = links.findIndex((link) => link.id === linkId);
      if (index === -1) return false;
      links.splice(index, 1);
      return true;
    },
    /**
     * POST /api/projects/{id}/syncs 의 목업.
     * Issue/PR 상태를 링크에 다시 반영하고, 닫힌 Issue나 병합된 PR이 걸린 Task를 완료로 올린다.
     * 실제 계산 규칙은 팀원 B 담당이며 여기서는 화면 피드백(갱신 건수·시각) 확인이 목적이다.
     */
    sync(projectId: string): { syncedAt: string; updatedTaskCount: number; suggestedCount: number } {
      const syncedAt = new Date().toISOString();
      // 서버처럼 프로젝트 응답의 lastSyncedAt도 같은 값으로 바꾼다(Dashboard 상시 표시).
      const project = projects.find((p) => p.id === projectId);
      if (project) project.lastSyncedAt = syncedAt;
      const links = ensure(linksByProject, projectId);
      const updatedTaskIds = new Set<string>();

      for (const link of links) {
        const item = findItem(projectId, link.itemType, link.githubItemNumber);
        if (!item) continue;
        link.githubState = item.state;
        link.lastSyncedAt = syncedAt;

        // 서버 규칙(12회차)과 같게: Issue는 닫히면, PR은 병합돼야 끝난 것으로 본다. 병합 없이 닫힌 PR은 완료로 치지 않는다.
        const isDone =
          item.state === "MERGED" || (link.itemType === "issue" && item.state === "CLOSED");
        const task = link.taskId ? db.tasks.get(projectId, link.taskId) : undefined;
        if (isDone && task && task.status !== "DONE") {
          task.status = "DONE";
          updatedTaskIds.add(task.id);
        }
      }

      if (updatedTaskIds.size > 0) recalcProjectProgress(projectId);
      return { syncedAt, updatedTaskCount: updatedTaskIds.size, suggestedCount: 0 };
    },
  },
};

export function resetDb() {
  projects = clone(mockProjects);
  webhookByProject.clear();
  invitedMembersByProject.clear();
  tasksByProject.clear();
  tasksByProject.set("1", clone(mockFlatTasks));
  repositories = clone(mockRepositories);
  issuesByProject.clear();
  issuesByProject.set("1", clone(mockIssues));
  issuesByProject.set("4", clone(mockDocsSiteIssues));
  pullsByProject.clear();
  pullsByProject.set("1", clone(mockPulls));
  linksByProject.clear();
  linksByProject.set("1", clone(mockTaskGithubLinks));
  suggestionsByProject.clear();
  suggestionsByProject.set("1", clone(mockLinkSuggestions));
}
