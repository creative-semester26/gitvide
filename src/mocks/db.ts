import { mockProjects, type Project } from "@/lib/domains/project";
import { mockFlatTasks, type FlatTask, type TaskStatus } from "@/lib/domains/task";
import {
  mockMembers,
  type Member,
  type MemberProgress,
} from "@/lib/domains/member";
import { calcMemberStats } from "@/lib/member-stats";
import {
  mockIssues,
  mockPulls,
  mockRepositories,
  mockTaskGithubLinks,
  type GithubItem,
  type GithubItemType,
  type RepoLink,
  type Repository,
  type TaskGithubLink,
} from "@/lib/domains/github";
import { buildTaskTree, calcProgress, calcTaskProgressRates } from "@/lib/task-tree";

/**
 * MSW 핸들러가 읽고 쓰는 인메모리 "DB". 페이지를 이동해도 핸들러는 항상 이 모듈을
 * 다시 import하므로(모듈 캐시) 브라우저 세션 동안은 상태가 유지된다.
 * 새로고침하면 초기 mock 데이터로 리셋된다 — 데모/개발 환경이므로 의도된 동작.
 *
 * 모든 도메인 타입은 src/lib/domains/*.ts의 것을 그대로 재사용한다. 응답 형태가
 * 백엔드와 확정되면(docs/api-requirements-frontend.md) 이 파일과 handlers.ts만
 * 고치면 되도록, 컴포넌트는 항상 handlers.ts가 내려주는 JSON만 알면 된다.
 */

// mock 배열은 여러 프로젝트/컴포넌트가 공유하는 참조이므로, DB는 항상 깊은 복제로 시작해
// 원본 mock 상수를 변경하지 않는다.
function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

let projects: Project[] = clone(mockProjects);

// task는 프로젝트마다 독립적이어야 하지만, 현재 화면은 전부 프로젝트 "1"(GitVide) 기준
// mock만 가지고 있다. 그 외 프로젝트 id로 접근하면 빈 배열로 시작한다.
const tasksByProject = new Map<string, FlatTask[]>([["1", clone(mockFlatTasks)]]);

const members: Member[] = clone(mockMembers);

let repositories: Repository[] = clone(mockRepositories);

// 프로젝트당 연결 Repository는 1건이다(B 명세: 이미 연결되어 있으면 REPO_ALREADY_LINKED).
const repoLinkByProject = new Map<string, RepoLink>([
  [
    "1",
    {
      projectId: "1",
      githubRepoId: mockRepositories[0].id,
      repositoryFullName: mockRepositories[0].fullName,
      linkedAt: "2026-09-14T02:00:00Z",
    },
  ],
]);

const issuesByProject = new Map<string, GithubItem[]>([["1", clone(mockIssues)]]);
const pullsByProject = new Map<string, GithubItem[]>([["1", clone(mockPulls)]]);
const linksByProject = new Map<string, TaskGithubLink[]>([
  ["1", clone(mockTaskGithubLinks)],
]);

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

function createId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** 링크가 가리키는 Issue/PR을 프로젝트 안에서 찾는다. */
function findItem(
  projectId: string,
  itemType: GithubItemType,
  number: number
): GithubItem | undefined {
  const pool =
    itemType === "issue"
      ? ensure(issuesByProject, projectId)
      : ensure(pullsByProject, projectId);
  return pool.find((item) => item.number === number);
}

export const db = {
  projects: {
    list(): Project[] {
      return projects;
    },
    get(id: string): Project | undefined {
      return projects.find((p) => p.id === id);
    },
    create(input: { name: string; description: string }): Project {
      const project: Project = {
        id: createId("p"),
        name: input.name,
        description: input.description,
        memberCount: members.length,
        progress: 0,
      };
      projects.push(project);
      ensureProjectTasks(project.id);
      return project;
    },
    update(
      id: string,
      patch: Partial<Pick<Project, "name" | "description">>
    ): Project | undefined {
      const project = projects.find((p) => p.id === id);
      if (!project) return undefined;
      Object.assign(project, patch);
      return project;
    },
    /** 프로젝트와 그에 딸린 Task·GitHub 연동 데이터를 함께 지운다. */
    remove(id: string): boolean {
      const index = projects.findIndex((p) => p.id === id);
      if (index === -1) return false;
      projects.splice(index, 1);
      tasksByProject.delete(id);
      repoLinkByProject.delete(id);
      issuesByProject.delete(id);
      pullsByProject.delete(id);
      linksByProject.delete(id);
      return true;
    },
    /**
     * GET /api/projects/{id}/progress 응답.
     * 전체 진행률은 완료된 리프 Task 비율이고, Task별 진행률은 리프는 0/100,
     * 상위 Task는 하위 리프 평균이다. 가중치('진행 중'을 0.5로 셀지 등)는 아직
     * 팀원 B와 확정되지 않았다 — docs/api-requirements-frontend.md 2-1.
     */
    progress(projectId: string) {
      const tree = buildTaskTree(ensureProjectTasks(projectId));
      return {
        projectProgress: calcProgress(tree),
        tasks: calcTaskProgressRates(tree),
      };
    },
  },

  tasks: {
    listFlat(projectId: string): FlatTask[] {
      return ensureProjectTasks(projectId);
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
      input: {
        title: string;
        assignee: string;
        status?: TaskStatus;
        parentId?: string | null;
        linkedIssue?: string;
      }
    ): FlatTask {
      const task: FlatTask = {
        id: createId("t"),
        parentId: input.parentId ?? null,
        title: input.title,
        status: input.status ?? "미시작",
        assignee: input.assignee,
        linkedIssue: input.linkedIssue,
      };
      ensureProjectTasks(projectId).push(task);
      recalcProjectProgress(projectId);
      return task;
    },
    createMany(
      projectId: string,
      inputs: Array<{ title: string; assignee: string; status?: TaskStatus }>
    ): FlatTask[] {
      const created = inputs.map((input) =>
        this.create(projectId, input)
      );
      return created;
    },
    update(
      projectId: string,
      taskId: string,
      patch: Partial<Omit<FlatTask, "id">>
    ): FlatTask | undefined {
      const list = ensureProjectTasks(projectId);
      const task = list.find((t) => t.id === taskId);
      if (!task) return undefined;
      Object.assign(task, patch);
      recalcProjectProgress(projectId);
      return task;
    },
    remove(projectId: string, taskId: string): void {
      const list = ensureProjectTasks(projectId);
      // 하위 Task도 함께 제거한다(재귀적으로 parentId를 따라간다).
      const idsToRemove = new Set([taskId]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const t of list) {
          if (t.parentId && idsToRemove.has(t.parentId) && !idsToRemove.has(t.id)) {
            idsToRemove.add(t.id);
            changed = true;
          }
        }
      }
      const remaining = list.filter((t) => !idsToRemove.has(t.id));
      tasksByProject.set(projectId, remaining);
      // 사라진 Task에 걸려 있던 매핑도 함께 정리한다.
      const links = ensure(linksByProject, projectId).filter(
        (link) => !idsToRemove.has(link.taskId)
      );
      linksByProject.set(projectId, links);
      recalcProjectProgress(projectId);
    },
  },

  members: {
    /** 담당자 선택 목록용 팀 로스터. 진행 지표는 포함하지 않는다. */
    list(): Member[] {
      return members;
    },
    /** 프로젝트 화면용. 담당 건수·완료율을 그 프로젝트의 Task에서 산출한다. */
    listByProject(projectId: string): MemberProgress[] {
      return calcMemberStats(members, ensure(tasksByProject, projectId));
    },
  },

  github: {
    listRepositories(): Repository[] {
      return repositories;
    },
    getRepoLink(projectId: string): RepoLink | undefined {
      return repoLinkByProject.get(projectId);
    },
    linkRepo(
      projectId: string,
      input: { githubRepoId: number; repositoryFullName: string }
    ): RepoLink {
      const link: RepoLink = {
        projectId,
        githubRepoId: input.githubRepoId,
        repositoryFullName: input.repositoryFullName,
        linkedAt: new Date().toISOString(),
      };
      repoLinkByProject.set(projectId, link);
      return link;
    },
    unlinkRepo(projectId: string): void {
      repoLinkByProject.delete(projectId);
    },
    listIssues(projectId: string): GithubItem[] {
      return ensure(issuesByProject, projectId);
    },
    listPulls(projectId: string): GithubItem[] {
      return ensure(pullsByProject, projectId);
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
        taskId: input.taskId,
        itemType: input.itemType,
        githubItemNumber: input.githubItemNumber,
        githubState: item.state,
        lastSyncedAt: new Date().toISOString(),
      };
      ensure(linksByProject, projectId).push(link);
      return link;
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
     * Issue/PR 상태를 링크에 다시 반영하고, 닫히거나 병합된 항목이 걸린 Task를 완료로 올린다.
     * 실제 계산 규칙은 팀원 B 담당이며 여기서는 화면 피드백(갱신 건수·시각) 확인이 목적이다.
     */
    sync(projectId: string): { syncedAt: string; updatedTaskCount: number } {
      const syncedAt = new Date().toISOString();
      const links = ensure(linksByProject, projectId);
      const updatedTaskIds = new Set<string>();

      for (const link of links) {
        const item = findItem(projectId, link.itemType, link.githubItemNumber);
        if (!item) continue;
        link.githubState = item.state;
        link.lastSyncedAt = syncedAt;

        const isDone = item.state === "merged" || item.state === "closed";
        const task = db.tasks.get(projectId, link.taskId);
        if (isDone && task && task.status !== "완료") {
          task.status = "완료";
          updatedTaskIds.add(task.id);
        }
      }

      if (updatedTaskIds.size > 0) recalcProjectProgress(projectId);
      return { syncedAt, updatedTaskCount: updatedTaskIds.size };
    },
  },
};

export function resetDb() {
  projects = clone(mockProjects);
  tasksByProject.clear();
  tasksByProject.set("1", clone(mockFlatTasks));
  repositories = clone(mockRepositories);
  repoLinkByProject.clear();
  repoLinkByProject.set("1", {
    projectId: "1",
    githubRepoId: mockRepositories[0].id,
    repositoryFullName: mockRepositories[0].fullName,
    linkedAt: "2026-09-14T02:00:00Z",
  });
  issuesByProject.clear();
  issuesByProject.set("1", clone(mockIssues));
  pullsByProject.clear();
  pullsByProject.set("1", clone(mockPulls));
  linksByProject.clear();
  linksByProject.set("1", clone(mockTaskGithubLinks));
}
