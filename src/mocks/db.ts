import { mockProjects, type Project } from "@/lib/domains/project";
import { mockFlatTasks, type FlatTask, type TaskStatus } from "@/lib/domains/task";
import { mockMembers, type Member } from "@/lib/domains/member";
import {
  mockGithubActivity,
  mockRepositories,
  mockIssuesAndPrs,
  type GithubActivity,
  type Repository,
  type IssueOrPr,
} from "@/lib/domains/github";
import { buildTaskTree, calcProgress } from "@/lib/task-tree";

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

const activityByProject = new Map<string, GithubActivity[]>([
  ["1", clone(mockGithubActivity)],
]);

let repositories: Repository[] = clone(mockRepositories);

const issuesByProject = new Map<string, IssueOrPr[]>([
  ["1", clone(mockIssuesAndPrs)],
]);

function ensureProjectTasks(projectId: string): FlatTask[] {
  if (!tasksByProject.has(projectId)) tasksByProject.set(projectId, []);
  return tasksByProject.get(projectId)!;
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
  },

  tasks: {
    listFlat(projectId: string): FlatTask[] {
      return ensureProjectTasks(projectId);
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
      recalcProjectProgress(projectId);
    },
  },

  members: {
    list(): Member[] {
      return members;
    },
  },

  github: {
    listRepositories(): Repository[] {
      return repositories;
    },
    listActivity(projectId: string): GithubActivity[] {
      if (!activityByProject.has(projectId)) activityByProject.set(projectId, []);
      return activityByProject.get(projectId)!;
    },
    listIssues(projectId: string): IssueOrPr[] {
      if (!issuesByProject.has(projectId)) issuesByProject.set(projectId, []);
      return issuesByProject.get(projectId)!;
    },
    mapIssueToTask(
      projectId: string,
      issueId: string,
      taskTitle: string | null
    ): IssueOrPr | undefined {
      const list = this.listIssues(projectId);
      const issue = list.find((i) => i.id === issueId);
      if (!issue) return undefined;
      issue.mappedTask = taskTitle ?? undefined;
      return issue;
    },
  },
};

export function resetDb() {
  projects = clone(mockProjects);
  tasksByProject.clear();
  tasksByProject.set("1", clone(mockFlatTasks));
  repositories = clone(mockRepositories);
  activityByProject.clear();
  activityByProject.set("1", clone(mockGithubActivity));
  issuesByProject.clear();
  issuesByProject.set("1", clone(mockIssuesAndPrs));
}
