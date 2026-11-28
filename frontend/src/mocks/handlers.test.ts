import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { setupServer } from "msw/node";
import { handlers } from "@/mocks/handlers";
import { resetDb } from "@/mocks/db";
import type { ApiResponse } from "@/lib/api";
import type { FlatTask, Task, TaskStatusUpdateResult } from "@/lib/domains/task";
import type {
  AppliedRepositoryTaskDraft,
  GithubItem,
  Repository,
  RepositoryConnection,
  RepositoryDocumentList,
  RepositoryTaskDraft,
  TaskGithubLink,
} from "@/lib/domains/github";
import type { Project } from "@/lib/domains/project";
import type { ProjectProgress } from "@/lib/services/project";
import { flattenTaskTree } from "@/lib/task-tree";

/**
 * 목 API가 팀원 A의 프로젝트(4주차)·Task(5주차) API, 팀원 B의 GitHub 연동(6주차) API대로
 * 동작하는지 확인한다. 아직 서버에 없는 매핑·동기화는 3주차 명세 기준이다.
 * 실제 백엔드로 교체할 때 이 테스트가 그대로 계약 확인용 체크리스트가 된다.
 */

const server = setupServer(...handlers);
const BASE = "http://localhost";

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetDb();
});
afterAll(() => server.close());

/** Task 트리 조회 응답을 평탄 배열로 받는다. */
async function listTasks(projectId: string): Promise<FlatTask[]> {
  const { body } = await call<Task[]>(`/api/projects/${projectId}/tasks`);
  if (!body.success) throw new Error("실패 응답");
  return flattenTaskTree(body.data);
}

function json(method: string, payload: unknown): RequestInit {
  return { method, body: JSON.stringify(payload) };
}

async function call<T>(
  path: string,
  init?: RequestInit
): Promise<{ status: number; body: ApiResponse<T> }> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  return { status: res.status, body: (await res.json()) as ApiResponse<T> };
}

describe("진행률 조회 (팀원 B 8주차 구현)", () => {
  it("전체 진행률 정수와 Task별 진행률을 함께 내려준다", async () => {
    const { body } = await call<ProjectProgress>("/api/projects/1/progress");

    expect(body.success).toBe(true);
    if (!body.success) return;
    expect(Number.isInteger(body.data.projectProgress)).toBe(true);
    expect(body.data.tasks.length).toBeGreaterThan(0);
    expect(body.data.tasks[0]).toHaveProperty("taskId");
    expect(body.data.tasks[0]).toHaveProperty("progressRate");
  });

  it("리프 상태별 개수를 함께 주고, 전체 진행률은 그 개수로 계산한 값과 같다", async () => {
    const { body } = await call<ProjectProgress>("/api/projects/1/progress");
    if (!body.success) throw new Error("실패 응답");
    const { total, notStarted, inProgress, done } = body.data.leafCounts;

    expect(total).toBe(notStarted + inProgress + done);
    expect(body.data.projectProgress).toBe(Math.round((done / total) * 100));
  });

  it("Task가 없는 프로젝트는 0%와 빈 개수를 준다", async () => {
    const { body } = await call<ProjectProgress>("/api/projects/2/progress");
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.projectProgress).toBe(0);
    expect(body.data.leafCounts).toEqual({ total: 0, notStarted: 0, inProgress: 0, done: 0 });
  });

  it("없는 프로젝트는 PROJECT_NOT_FOUND 404", async () => {
    const { status, body } = await call("/api/projects/none/progress");
    expect(status).toBe(404);
    expect(body.success).toBe(false);
    if (body.success) return;
    expect(body.errorCode).toBe("PROJECT_NOT_FOUND");
  });
});

type ServerItem = Omit<GithubItem, "itemType">;

describe("Repository 목록 (팀원 B 6주차)", () => {
  it("항목은 githubId(문자열)·fullName·private·owner·permissions를 가진다", async () => {
    const { body } = await call<Repository[]>("/api/projects/1/github/repos");
    if (!body.success) throw new Error("실패 응답");
    const [repo] = body.data;
    expect(typeof repo.githubId).toBe("string");
    expect(repo.fullName).toBe(`${repo.owner.githubLogin}/${repo.name}`);
    expect(typeof repo.private).toBe("boolean");
    expect(repo.permissions).toEqual({ admin: false, push: true, pull: true });
  });

  it("MEMBER는 목록을 볼 수 없다 (403 PROJECT_ACCESS_DENIED)", async () => {
    // 프로젝트 3에서 내 역할은 MEMBER다.
    const { status, body } = await call("/api/projects/3/github/repos");
    expect(status).toBe(403);
    expect(body.success === false && body.errorCode).toBe("PROJECT_ACCESS_DENIED");
  });
});

describe("Repository 연결 (팀원 B 6주차)", () => {
  function connect(projectId: string, repositoryFullName: unknown) {
    return call<RepositoryConnection>(
      `/api/projects/${projectId}/github/repository`,
      json("PUT", { repositoryFullName })
    );
  }

  it("이미 연결되어 있어도 PUT으로 교체되고, 프로젝트 응답에 반영된다", async () => {
    const { body } = await connect("1", "creative-semester26/backend");
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.repositoryFullName).toBe("creative-semester26/backend");
    expect(body.data.repository.name).toBe("backend");

    const project = await call<Project>("/api/projects/1");
    expect(project.body.success && project.body.data.repositoryFullName).toBe(
      "creative-semester26/backend"
    );
  });

  it("GitHub 정식 이름(대소문자)으로 저장한다", async () => {
    const { body } = await connect("2", "  Creative-Semester26/FRONT ");
    expect(body.success && body.data.repositoryFullName).toBe("creative-semester26/front");
  });

  it("owner/repository 형식이 아니면 400 VALIDATION_ERROR", async () => {
    for (const name of ["front", "a/b/c", "", 123]) {
      const { status, body } = await connect("1", name);
      expect(status).toBe(400);
      expect(body.success === false && body.errorCode).toBe("VALIDATION_ERROR");
    }
  });

  it("접근할 수 없는 저장소면 404 GITHUB_REPOSITORY_NOT_ACCESSIBLE이고 기존 연결은 유지된다", async () => {
    const { status, body } = await connect("1", "someone/private-repo");
    expect(status).toBe(404);
    expect(body.success === false && body.errorCode).toBe("GITHUB_REPOSITORY_NOT_ACCESSIBLE");

    const project = await call<Project>("/api/projects/1");
    expect(project.body.success && project.body.data.repositoryFullName).toBe(
      "creative-semester26/front"
    );
  });

  it("MEMBER는 연결할 수 없다 (403 PROJECT_ACCESS_DENIED)", async () => {
    const { status, body } = await connect("3", "creative-semester26/front");
    expect(status).toBe(403);
    expect(body.success === false && body.errorCode).toBe("PROJECT_ACCESS_DENIED");
  });

  it("연결 해제는 프로젝트 수정으로 null을 보낸다", async () => {
    const { body } = await call<Project>(
      "/api/projects/1",
      json("PATCH", { repositoryFullName: null })
    );
    expect(body.success && body.data.repositoryFullName).toBeNull();
  });
});

describe("Issue / PR 목록 (팀원 B 6주차)", () => {
  it("Repository가 연결되지 않은 프로젝트는 404 NOT_FOUND", async () => {
    const { status, body } = await call("/api/projects/2/github/issues");
    expect(status).toBe(404);
    expect(body.success === false && body.errorCode).toBe("NOT_FOUND");
  });

  it("state를 생략하면 전체를 주고, 상태 값은 대문자다", async () => {
    const { body } = await call<ServerItem[]>("/api/projects/1/github/pulls");
    if (!body.success) throw new Error("실패 응답");
    expect(new Set(body.data.map((item) => item.state))).toEqual(
      new Set(["OPEN", "CLOSED", "MERGED"])
    );
  });

  it("state로 필터링한다", async () => {
    const { body } = await call<ServerItem[]>("/api/projects/1/github/pulls?state=MERGED");
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.length).toBeGreaterThan(0);
    expect(body.data.every((item) => item.state === "MERGED")).toBe(true);
  });

  it("소문자·빈 값·중복 지정·Issue에 MERGED는 400 VALIDATION_ERROR", async () => {
    for (const query of [
      "issues?state=open",
      "issues?state=",
      "issues?state=OPEN&state=CLOSED",
      "issues?state=MERGED",
    ]) {
      const { status, body } = await call(`/api/projects/1/github/${query}`);
      expect(status, query).toBe(400);
      expect(body.success === false && body.errorCode).toBe("VALIDATION_ERROR");
    }
  });

  it("담당자가 프로젝트 멤버면 userId를, 아니면 null을 붙인다", async () => {
    const { body } = await call<ServerItem[]>("/api/projects/1/github/issues");
    if (!body.success) throw new Error("실패 응답");
    const issue24 = body.data.find((item) => item.number === 24)!;
    expect(issue24.assignees.map((a) => [a.githubLogin, a.userId])).toEqual([
      ["seoyeon-lee", "u2"],
      ["outside-contributor", null],
    ]);
    expect(issue24.htmlUrl).toBe("https://github.com/creative-semester26/front/issues/24");
  });

  it("응답에는 itemType이 없다 (서비스 계층이 붙인다)", async () => {
    const { body } = await call<ServerItem[]>("/api/projects/1/github/issues");
    if (!body.success) throw new Error("실패 응답");
    expect(body.data[0]).not.toHaveProperty("itemType");
  });
});

describe("Task-Issue/PR 매핑 (팀원 B 8주차 구현)", () => {
  it("Task id와 항목 번호로 매핑을 등록한다", async () => {
    const { body } = await call<TaskGithubLink>(
      "/api/tasks/t1-2/github-links",
      json("POST", { itemType: "issue", githubItemNumber: 24 })
    );
    if (!body.success) throw new Error("실패 응답");
    expect(body.data).toMatchObject({
      projectId: "1",
      taskId: "t1-2",
      itemType: "issue",
      githubItemNumber: 24,
      githubState: "OPEN",
    });
  });

  it("itemType은 소문자만 받는다 (대문자는 VALIDATION_ERROR 400)", async () => {
    const { status, body } = await call(
      "/api/tasks/t1-2/github-links",
      json("POST", { itemType: "ISSUE", githubItemNumber: 24 })
    );
    expect(status).toBe(400);
    expect(body.success === false && body.errorCode).toBe("VALIDATION_ERROR");
  });

  it("이미 해제한 매핑을 다시 해제하면 LINK_NOT_FOUND 404", async () => {
    await call("/api/projects/1/github-links/gl1", { method: "DELETE" });
    const { status, body } = await call("/api/projects/1/github-links/gl1", {
      method: "DELETE",
    });
    expect(status).toBe(404);
    expect(body.success === false && body.errorCode).toBe("LINK_NOT_FOUND");
  });

  it("Task를 지워도 매핑은 taskId: null로 남고, 같은 항목은 여전히 중복으로 막힌다", async () => {
    // PR #21은 t2-1에 매핑되어 있다. t2를 지우면 t2-1도 함께 지워진다.
    await call("/api/projects/1/tasks/t2", { method: "DELETE" });

    const links = await call<TaskGithubLink[]>("/api/projects/1/github-links");
    if (!links.body.success) throw new Error("실패 응답");
    expect(links.body.data.find((l) => l.githubItemNumber === 21)?.taskId).toBeNull();

    const { status } = await call(
      "/api/tasks/t1-2/github-links",
      json("POST", { itemType: "pr", githubItemNumber: 21 })
    );
    expect(status).toBe(409);
  });

  it("없는 Task면 TASK_NOT_FOUND 404", async () => {
    const { status, body } = await call(
      "/api/tasks/nope/github-links",
      json("POST", { itemType: "issue", githubItemNumber: 24 })
    );
    expect(status).toBe(404);
    expect(body.success === false && body.errorCode).toBe("TASK_NOT_FOUND");
  });

  it("GitHub에 없는 번호면 GITHUB_ITEM_NOT_FOUND 404", async () => {
    const { status, body } = await call(
      "/api/tasks/t1-2/github-links",
      json("POST", { itemType: "issue", githubItemNumber: 9999 })
    );
    expect(status).toBe(404);
    expect(body.success === false && body.errorCode).toBe("GITHUB_ITEM_NOT_FOUND");
  });

  it("이미 매핑된 항목이면 LINK_ALREADY_EXISTS 409", async () => {
    // PR #12는 초기 데이터에서 t1-1에 매핑되어 있다.
    const { status, body } = await call(
      "/api/tasks/t1-2/github-links",
      json("POST", { itemType: "pr", githubItemNumber: 12 })
    );
    expect(status).toBe(409);
    expect(body.success === false && body.errorCode).toBe("LINK_ALREADY_EXISTS");
  });
});

describe("동기화 (팀원 A 9회차 계약)", () => {
  it("동기화 시각과 갱신 건수를 돌려준다", async () => {
    const { body } = await call<{ syncedAt: string; updatedTaskCount: number }>(
      "/api/projects/1/syncs",
      { method: "POST" }
    );
    if (!body.success) throw new Error("실패 응답");
    expect(Number.isNaN(new Date(body.data.syncedAt).getTime())).toBe(false);
    expect(typeof body.data.updatedTaskCount).toBe("number");
  });

  it("병합된 PR이 걸린 Task를 완료로 올린다", async () => {
    // #21(병합)은 이미 완료된 t2-1에 매핑되어 있다. 매핑을 해제하고 미완료 Task t3-2에 다시 건다.
    const links = await call<Array<{ id: string; githubItemNumber: number }>>(
      "/api/projects/1/github-links"
    );
    if (!links.body.success) throw new Error("실패 응답");
    const linkFor21 = links.body.data.find((l) => l.githubItemNumber === 21)!;
    await call(`/api/projects/1/github-links/${linkFor21.id}`, { method: "DELETE" });
    await call(
      "/api/tasks/t3-2/github-links",
      json("POST", { itemType: "pr", githubItemNumber: 21 })
    );

    const { body } = await call<{ updatedTaskCount: number }>("/api/projects/1/syncs", {
      method: "POST",
    });
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.updatedTaskCount).toBe(1);

    const tasks = await listTasks("1");
    expect(tasks.find((t) => t.id === "t3-2")?.status).toBe("DONE");
  });

  it("병합 없이 닫힌 PR이 걸린 Task는 완료하지 않는다(12회차 서버 규칙과 같게)", async () => {
    // #27은 병합 없이 닫힌 PR이다. 미완료 Task t3-2에 건다.
    await call(
      "/api/tasks/t3-2/github-links",
      json("POST", { itemType: "pr", githubItemNumber: 27 })
    );

    const { body } = await call<{ updatedTaskCount: number }>("/api/projects/1/syncs", {
      method: "POST",
    });
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.updatedTaskCount).toBe(0);

    const tasks = await listTasks("1");
    expect(tasks.find((t) => t.id === "t3-2")?.status).not.toBe("DONE");
  });

  it("동기화 시각을 프로젝트의 lastSyncedAt에도 남긴다", async () => {
    const { body } = await call<{ syncedAt: string }>("/api/projects/1/syncs", { method: "POST" });
    if (!body.success) throw new Error("실패 응답");
    const project = await call<Project>("/api/projects/1");
    if (!project.body.success) throw new Error("실패 응답");
    expect(project.body.data.lastSyncedAt).toBe(body.data.syncedAt);
  });

  it("같은 프로젝트를 동시에 동기화하면 뒤 요청은 409 SYNC_IN_PROGRESS", async () => {
    const [first, second] = await Promise.all([
      call("/api/projects/1/syncs", { method: "POST" }),
      call("/api/projects/1/syncs", { method: "POST" }),
    ]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(409);
    expect(second.body.success === false && second.body.errorCode).toBe("SYNC_IN_PROGRESS");
  });

  it("Repository 미연결이면 404 NOT_FOUND", async () => {
    const { status, body } = await call("/api/projects/2/syncs", { method: "POST" });
    expect(status).toBe(404);
    expect(body.success === false && body.errorCode).toBe("NOT_FOUND");
  });
});

describe("공통 실패 응답", () => {
  it("항상 errorCode를 포함한다", async () => {
    const { body } = await call("/api/projects/1/tasks", {
      method: "POST",
      body: JSON.stringify({ title: "   " }),
    });
    expect(body.success).toBe(false);
    if (body.success) return;
    expect(body.errorCode).toBe("VALIDATION_ERROR");
    expect(body.message.length).toBeGreaterThan(0);
  });
});

describe("팀원 목록 (팀원 A)", () => {
  it("실제 서버처럼 역할과 공개 프로필만 준다 — 진행 지표는 화면이 Task에서 산출한다", async () => {
    const { body } = await call<Array<Record<string, unknown>>>("/api/projects/1/members");
    if (!body.success) throw new Error("실패 응답");

    expect(Object.keys(body.data[0]).sort()).toEqual(["createdAt", "id", "role", "user"]);
    expect(body.data[0].user).toMatchObject({ id: "u1", name: "김도현" });
  });

  it("없는 프로젝트면 PROJECT_NOT_FOUND", async () => {
    const { body } = await call("/api/projects/999/members");
    expect(body.success === false && body.errorCode).toBe("PROJECT_NOT_FOUND");
  });
});

describe("AI Task 생성 (4주차 확정 계약)", () => {
  it("호출 즉시 저장하고 { tasks: [{ title, children }] }를 돌려준다", async () => {
    const before = await call<Array<{ id: string }>>("/api/projects/1/tasks");
    const { status, body } = await call<{
      tasks: Array<{ title: string; children: unknown[] }>;
    }>("/api/projects/1/task-generations", {
      method: "POST",
      body: JSON.stringify({ description: "팀 프로젝트 관리 도구" }),
    });

    expect(status).toBe(200);
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.tasks[0]).toHaveProperty("title");
    expect(body.data.tasks[0]).toHaveProperty("children");

    const after = await call<Array<{ id: string }>>("/api/projects/1/tasks");
    if (!before.body.success || !after.body.success) throw new Error("실패 응답");
    expect(after.body.data.length).toBeGreaterThan(before.body.data.length);
  });

  it("하위 Task는 부모 Task의 id를 parentId로 갖는다", async () => {
    await call("/api/projects/2/task-generations", {
      method: "POST",
      body: JSON.stringify({ description: "설명" }),
    });
    const tasks = await listTasks("2");
    const parent = tasks.find((t) => t.title === "회원 인증");
    const child = tasks.find((t) => t.title === "GitHub OAuth 로그인");
    expect(parent).toBeDefined();
    expect(child?.parentId).toBe(parent?.id);
  });

  it("설명이 비어 있으면 VALIDATION_ERROR", async () => {
    const { status, body } = await call("/api/projects/1/task-generations", {
      method: "POST",
      body: JSON.stringify({ description: "  " }),
    });
    expect(status).toBe(400);
    expect(body.success === false && body.errorCode).toBe("VALIDATION_ERROR");
  });

  it("없는 프로젝트면 PROJECT_NOT_FOUND 404", async () => {
    const { status, body } = await call("/api/projects/nope/task-generations", {
      method: "POST",
      body: JSON.stringify({ description: "설명" }),
    });
    expect(status).toBe(404);
    expect(body.success === false && body.errorCode).toBe("PROJECT_NOT_FOUND");
  });
});

describe("Access 토큰 재발급 (목)", () => {
  it("accessToken을 돌려준다", async () => {
    const { body } = await call<{ accessToken: string }>("/api/auth/refresh", {
      method: "POST",
    });
    expect(body.success && body.data.accessToken).toBeTruthy();
  });
});

/**
 * 팀원 A의 Task API(docs/api/api-tasks.md, PR #3·#4) 계약. 목 API가 서버와 같은 규칙으로
 * 거부해야 화면이 실제 서버에서 처음 보는 오류가 없다.
 */
describe("Task API (팀원 A 5주차 계약)", () => {
  it("트리로 응답하고, 같은 부모 아래에서는 생성 순서다", async () => {
    const { body } = await call<Task[]>("/api/projects/1/tasks");
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.map((t) => t.id)).toEqual(["t1", "t2", "t3", "t4"]);
    expect(body.data[1].children.map((t) => t.id)).toEqual(["t2-1", "t2-2", "t2-3"]);
  });

  it("생성하면 상태는 항상 NOT_STARTED이고 담당자는 사용자 객체로 온다", async () => {
    const { body } = await call<FlatTask>(
      "/api/projects/1/tasks",
      json("POST", { title: "새 Task", assigneeId: "u3" })
    );
    if (!body.success) throw new Error("실패 응답");
    expect(body.data).toMatchObject({
      status: "NOT_STARTED",
      parentId: null,
      assignee: { id: "u3", name: "박지민" },
    });
  });

  it("프로젝트 멤버가 아닌 담당자는 TASK_ASSIGNEE_NOT_MEMBER", async () => {
    const { status, body } = await call(
      "/api/projects/1/tasks",
      json("POST", { title: "새 Task", assigneeId: "stranger" })
    );
    expect(status).toBe(400);
    expect(body.success === false && body.errorCode).toBe("TASK_ASSIGNEE_NOT_MEMBER");
  });

  it("수정 API로 status를 보내면 VALIDATION_ERROR (상태는 전용 API)", async () => {
    const { body } = await call("/api/projects/1/tasks/t2-3", json("PATCH", { status: "DONE" }));
    expect(body.success === false && body.errorCode).toBe("VALIDATION_ERROR");
  });

  it("assigneeId: null로 담당자를 해제한다", async () => {
    const { body } = await call<FlatTask>(
      "/api/projects/1/tasks/t2-3",
      json("PATCH", { assigneeId: null })
    );
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.assignee).toBeNull();
  });

  it("자기 하위 Task 밑으로 옮기면 TASK_PARENT_INVALID (순환 방지)", async () => {
    const { body } = await call("/api/projects/1/tasks/t1", json("PATCH", { parentId: "t1-1" }));
    expect(body.success === false && body.errorCode).toBe("TASK_PARENT_INVALID");
  });

  it("5단계를 넘게 만들면 TASK_TREE_TOO_DEEP", async () => {
    // t1-1이 2단계다. 3·4·5단계까지는 만들 수 있고 6단계에서 거부된다.
    let parentId = "t1-1";
    for (let depth = 3; depth <= 5; depth += 1) {
      const { body } = await call<FlatTask>(
        "/api/projects/1/tasks",
        json("POST", { title: `${depth}단계`, parentId })
      );
      if (!body.success) throw new Error(`${depth}단계 생성 실패`);
      parentId = body.data.id;
    }
    const { body } = await call("/api/projects/1/tasks", json("POST", { title: "6단계", parentId }));
    expect(body.success === false && body.errorCode).toBe("TASK_TREE_TOO_DEEP");
  });

  it("DONE → NOT_STARTED는 TASK_INVALID_STATUS_TRANSITION", async () => {
    const { status, body } = await call(
      "/api/projects/1/tasks/t1-1/status",
      json("PATCH", { status: "NOT_STARTED" })
    );
    expect(status).toBe(400);
    expect(body.success === false && body.errorCode).toBe("TASK_INVALID_STATUS_TRANSITION");
  });

  it("완료되지 않은 하위 Task가 있으면 DONE은 409 TASK_CHILDREN_NOT_DONE", async () => {
    const { status, body } = await call(
      "/api/projects/1/tasks/t2/status",
      json("PATCH", { status: "DONE" })
    );
    expect(status).toBe(409);
    expect(body.success === false && body.errorCode).toBe("TASK_CHILDREN_NOT_DONE");
  });

  it("손자 Task를 시작하면 상위 Task들이 진행 중이 되고 가까운 부모부터 알려준다", async () => {
    // t4(미시작) > t4-1(미시작) > 새 Task
    const created = await call<FlatTask>(
      "/api/projects/1/tasks",
      json("POST", { title: "손자", parentId: "t4-1" })
    );
    if (!created.body.success) throw new Error("실패 응답");

    const { body } = await call<TaskStatusUpdateResult>(
      `/api/projects/1/tasks/${created.body.data.id}/status`,
      json("PATCH", { status: "IN_PROGRESS" })
    );
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.task.status).toBe("IN_PROGRESS");
    expect(body.data.changedAncestors).toEqual([
      { id: "t4-1", status: "IN_PROGRESS" },
      { id: "t4", status: "IN_PROGRESS" },
    ]);
  });

  it("하위가 모두 끝나도 상위를 자동으로 DONE 처리하지 않는다", async () => {
    await call("/api/projects/1/tasks/t3-2/status", json("PATCH", { status: "DONE" }));
    const tasks = await listTasks("1");
    expect(tasks.find((t) => t.id === "t3")?.status).toBe("IN_PROGRESS");
  });

  it("같은 상태로 요청하면 바꾸지 않고 현재 값을 돌려준다 (재시도 안전)", async () => {
    const { body } = await call<TaskStatusUpdateResult>(
      "/api/projects/1/tasks/t1-1/status",
      json("PATCH", { status: "DONE" })
    );
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.changedAncestors).toEqual([]);
  });

  it("완료된 Task 밑에 추가하면 상위가 다시 진행 중으로 열린다 (생성 응답에는 알려주지 않음)", async () => {
    const { body } = await call<FlatTask>(
      "/api/projects/1/tasks",
      json("POST", { title: "추가 작업", parentId: "t1" })
    );
    if (!body.success) throw new Error("실패 응답");
    expect(body.data).not.toHaveProperty("changedAncestors");

    const tasks = await listTasks("1");
    expect(tasks.find((t) => t.id === "t1")?.status).toBe("IN_PROGRESS");
  });

  it("삭제는 하위까지 지우고 지운 개수를 돌려준다", async () => {
    const { body } = await call<{ id: string; deletedCount: number }>(
      "/api/projects/1/tasks/t2",
      { method: "DELETE" }
    );
    if (!body.success) throw new Error("실패 응답");
    expect(body.data).toEqual({ id: "t2", deletedCount: 4 });
    expect((await listTasks("1")).some((t) => t.id.startsWith("t2"))).toBe(false);
  });
});

describe("역할별 권한 (팀원 A 권한 표)", () => {
  // 목업 프로젝트의 내 역할: 1 = OWNER, 2 = ADMIN, 3 = MEMBER

  it("MEMBER는 Task를 만들 수 있지만 지울 수 없다 (403 PROJECT_ACCESS_DENIED)", async () => {
    const created = await call<FlatTask>("/api/projects/3/tasks", json("POST", { title: "멤버 Task" }));
    if (!created.body.success) throw new Error("실패 응답");

    const { status, body } = await call(`/api/projects/3/tasks/${created.body.data.id}`, {
      method: "DELETE",
    });
    expect(status).toBe(403);
    expect(body.success === false && body.errorCode).toBe("PROJECT_ACCESS_DENIED");
  });

  it("MEMBER는 프로젝트를 수정할 수 없다", async () => {
    const { status } = await call("/api/projects/3", json("PATCH", { name: "변경" }));
    expect(status).toBe(403);
  });

  it("ADMIN은 수정할 수 있지만 삭제는 소유자만 (403 PROJECT_OWNER_REQUIRED)", async () => {
    const updated = await call("/api/projects/2", json("PATCH", { name: "변경" }));
    expect(updated.status).toBe(200);

    const { status, body } = await call("/api/projects/2", { method: "DELETE" });
    expect(status).toBe(403);
    expect(body.success === false && body.errorCode).toBe("PROJECT_OWNER_REQUIRED");
  });

  it("수정 응답에는 myRole·memberCount가 없다 (실제 서버와 같게)", async () => {
    const { body } = await call<Record<string, unknown>>(
      "/api/projects/1",
      json("PATCH", { name: "GitVide 2" })
    );
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.name).toBe("GitVide 2");
    expect(body.data).not.toHaveProperty("myRole");
    expect(body.data).not.toHaveProperty("memberCount");
  });

  it("상세·목록 응답의 taskCount는 실제 Task 수다(서버 _count.tasks)", async () => {
    const one = await call<Project>("/api/projects/1");
    const four = await call<Project>("/api/projects/4");
    const list = await call<Project[]>("/api/projects");
    if (!one.body.success || !four.body.success || !list.body.success) throw new Error("실패 응답");
    expect(one.body.data.taskCount).toBe((await listTasks("1")).length);
    expect(four.body.data.taskCount).toBe(0);
    expect(list.body.data.find((p) => p.id === "4")?.taskCount).toBe(0);
  });

  it("목록 응답에는 내 역할과 멤버 수가 있다", async () => {
    const { body } = await call<Array<{ id: string; myRole: string; memberCount: number }>>(
      "/api/projects"
    );
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.map((p) => p.myRole)).toEqual(["OWNER", "ADMIN", "MEMBER", "OWNER"]);
  });
});

describe("프로젝트 마감일·Discord 일일 요약 (팀원 A 11회차 계약)", () => {
  const WEBHOOK = "https://discord.com/api/webhooks/123/secret-token_1";

  it("마감일을 저장하고, 빈 문자열이면 해제한다", async () => {
    const saved = await call<Project>("/api/projects/1", json("PATCH", { dueDate: "2026-12-21" }));
    expect(saved.status).toBe(200);
    if (!saved.body.success) throw new Error("실패 응답");
    expect(saved.body.data.dueDate).toBe("2026-12-21");

    const cleared = await call<Project>("/api/projects/1", json("PATCH", { dueDate: "" }));
    if (!cleared.body.success) throw new Error("실패 응답");
    expect(cleared.body.data.dueDate).toBeNull();
  });

  it("달력에 없는 날짜는 VALIDATION_ERROR다", async () => {
    const { status, body } = await call<Project>(
      "/api/projects/1",
      json("PATCH", { dueDate: "2026-02-30" })
    );
    expect(status).toBe(400);
    expect(body.success).toBe(false);
    if (body.success) return;
    expect(body.errorCode).toBe("VALIDATION_ERROR");
  });

  it("웹훅 주소를 저장하면 설정 여부만 돌려주고 주소는 응답에 넣지 않는다", async () => {
    const res = await fetch(`${BASE}/api/projects/1`, {
      headers: { "Content-Type": "application/json" },
      ...json("PATCH", { discordWebhookUrl: WEBHOOK }),
    });
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(text).not.toContain("secret-token_1");
    expect((JSON.parse(text) as ApiResponse<Project>).success).toBe(true);
    const detail = await call<Project>("/api/projects/1");
    if (!detail.body.success) throw new Error("실패 응답");
    expect(detail.body.data.discordWebhookConfigured).toBe(true);
    expect(JSON.stringify(detail.body)).not.toContain("secret-token_1");
  });

  it("Discord 웹훅 형식이 아닌 주소는 VALIDATION_ERROR이고, null이면 해제한다", async () => {
    const bad = await call<Project>(
      "/api/projects/1",
      json("PATCH", { discordWebhookUrl: "https://evil.com/api/webhooks/1/x" })
    );
    expect(bad.status).toBe(400);

    await call<Project>("/api/projects/1", json("PATCH", { discordWebhookUrl: WEBHOOK }));
    const cleared = await call<Project>("/api/projects/1", json("PATCH", { discordWebhookUrl: null }));
    if (!cleared.body.success) throw new Error("실패 응답");
    expect(cleared.body.data.discordWebhookConfigured).toBe(false);
  });

  it("MEMBER는 마감일·웹훅을 바꿀 수 없다", async () => {
    const { status, body } = await call<Project>(
      "/api/projects/3",
      json("PATCH", { dueDate: "2026-12-21" })
    );
    expect(status).toBe(403);
    if (body.success) throw new Error("성공하면 안 됨");
    expect(body.errorCode).toBe("PROJECT_ACCESS_DENIED");
  });

  it("웹훅이 없으면 테스트 전송은 DISCORD_WEBHOOK_NOT_CONFIGURED다", async () => {
    const { status, body } = await call("/api/projects/1/discord-summaries", { method: "POST" });
    expect(status).toBe(400);
    if (body.success) throw new Error("성공하면 안 됨");
    expect(body.errorCode).toBe("DISCORD_WEBHOOK_NOT_CONFIGURED");
  });

  it("웹훅을 저장한 뒤 테스트 전송하면 보낸 시각과 내용을 준다", async () => {
    await call<Project>("/api/projects/1", json("PATCH", { discordWebhookUrl: WEBHOOK }));
    const { status, body } = await call<{ sentAt: string; content: string }>(
      "/api/projects/1/discord-summaries",
      { method: "POST" }
    );
    expect(status).toBe(200);
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.sentAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(body.data.content.length).toBeGreaterThan(0);
  });

  it("MEMBER는 테스트 전송을 할 수 없다", async () => {
    const { status } = await call("/api/projects/3/discord-summaries", { method: "POST" });
    expect(status).toBe(403);
  });
});

describe("Task에서 GitHub Issue 만들기 (팀원 A 10회차 계약)", () => {
  type Draft = { title: string; body: string };
  type Created = { issue: GithubItem; link: TaskGithubLink };

  /** 하위 Task가 있는 Task와 그 하위 제목들 */
  async function parentWithChildren() {
    const tasks = await listTasks("1");
    const parent = tasks.find((t) => tasks.some((c) => c.parentId === t.id))!;
    const children = tasks.filter((t) => t.parentId === parent.id);
    return { parent, children };
  }

  it("AI 초안(팀원 B 11회차)도 본문 마지막 줄에 Task id를 담고, 출처 정보를 준다", async () => {
    const { parent } = await parentWithChildren();
    const { status, body } = await call<Draft & { source: { readmeIncluded: boolean } }>(
      `/api/tasks/${parent.id}/github-issues/ai-draft`,
      { method: "POST" }
    );
    expect(status).toBe(200);
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.body.trimEnd().endsWith(`Task: ${parent.id}`)).toBe(true);
    expect(typeof body.data.source.readmeIncluded).toBe("boolean");
  });

  it("초안은 Task 제목을 제목으로, 본문 마지막 줄에 Task id를 담는다", async () => {
    const { parent, children } = await parentWithChildren();
    const { status, body } = await call<Draft>(`/api/tasks/${parent.id}/github-issues/draft`);

    expect(status).toBe(200);
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.title).toBe(parent.title);
    expect(body.data.body.trimEnd().split("\n").at(-1)).toBe(`Task: ${parent.id}`);
    for (const child of children) {
      expect(body.data.body).toContain(`- [ ] ${child.title}`);
    }
  });

  it("만들면 다음 번호의 OPEN Issue를 만들고 그 Task에 매핑한다", async () => {
    const { parent } = await parentWithChildren();
    const before = await call<GithubItem[]>("/api/projects/1/github/issues");
    if (!before.body.success) throw new Error("실패 응답");
    const maxNumber = Math.max(...before.body.data.map((i) => i.number));

    const { status, body } = await call<Created>(
      `/api/tasks/${parent.id}/github-issues`,
      json("POST", { title: "새 Issue", body: "본문" })
    );

    expect(status).toBe(201);
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.issue.number).toBeGreaterThan(maxNumber);
    expect(body.data.issue.state).toBe("OPEN");
    expect(body.data.issue.title).toBe("새 Issue");
    expect(body.data.link.taskId).toBe(parent.id);
    expect(body.data.link.githubState).toBe("OPEN");
    expect(body.data.link.githubItemNumber).toBe(body.data.issue.number);

    const issues = await call<GithubItem[]>("/api/projects/1/github/issues");
    if (!issues.body.success) throw new Error("실패 응답");
    expect(issues.body.data.some((i) => i.number === body.data.issue.number)).toBe(true);
    const links = await call<TaskGithubLink[]>("/api/projects/1/github-links");
    if (!links.body.success) throw new Error("실패 응답");
    expect(links.body.data.some((l) => l.id === body.data.link.id)).toBe(true);
  });

  it("제목·본문을 생략하면 초안으로 채운다", async () => {
    const { parent } = await parentWithChildren();
    const { body } = await call<Created>(`/api/tasks/${parent.id}/github-issues`, json("POST", {}));
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.issue.title).toBe(parent.title);
  });

  it("제목이 256자를 넘으면 VALIDATION_ERROR다", async () => {
    const { parent } = await parentWithChildren();
    const { status, body } = await call<Created>(
      `/api/tasks/${parent.id}/github-issues`,
      json("POST", { title: "가".repeat(257) })
    );
    expect(status).toBe(400);
    if (body.success) throw new Error("성공하면 안 됨");
    expect(body.errorCode).toBe("VALIDATION_ERROR");
  });

  it("없는 Task는 TASK_NOT_FOUND다", async () => {
    const { status, body } = await call<Draft>("/api/tasks/nope/github-issues/draft");
    expect(status).toBe(404);
    if (body.success) throw new Error("성공하면 안 됨");
    expect(body.errorCode).toBe("TASK_NOT_FOUND");
  });

  it("저장소가 연결되지 않은 프로젝트의 Task는 NOT_FOUND다", async () => {
    const { parent } = await parentWithChildren();
    await call<Project>("/api/projects/1", json("PATCH", { repositoryFullName: null }));
    const { status, body } = await call<Created>(
      `/api/tasks/${parent.id}/github-issues`,
      json("POST", { title: "x" })
    );
    expect(status).toBe(404);
    if (body.success) throw new Error("성공하면 안 됨");
    expect(body.errorCode).toBe("NOT_FOUND");
  });
});

describe("정체 Task (11회차 팀원 C 계약)", () => {
  type Stalled = {
    stalledAfterDays: number;
    tasks: Array<{ id: string; title: string; reason: string; idleDays: number }>;
  };

  it("진행 중 리프 Task만, 연결이 없으면 NO_LINK로 오래 멈춘 순서로 준다", async () => {
    const { status, body } = await call<Stalled>("/api/projects/1/stalled-tasks");
    expect(status).toBe(200);
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.stalledAfterDays).toBe(3);

    const tasks = await listTasks("1");
    const parentIds = new Set(tasks.map((t) => t.parentId));
    for (const stalled of body.data.tasks) {
      const task = tasks.find((t) => t.id === stalled.id)!;
      expect(task.status).toBe("IN_PROGRESS");
      expect(parentIds.has(task.id)).toBe(false);
      expect(["NO_LINK", "NO_RECENT_UPDATE"]).toContain(stalled.reason);
    }
    const days = body.data.tasks.map((t) => t.idleDays);
    expect(days).toEqual([...days].sort((a, b) => b - a));
  });

  it("Task가 없는 프로젝트는 빈 목록", async () => {
    const { body } = await call<Stalled>("/api/projects/4/stalled-tasks");
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.tasks).toEqual([]);
  });
});

describe("매핑 자동 추천 (팀원 D 제안 계약, 11회차 A 서버 구현)", () => {
  type Suggestion = {
    id: string;
    githubItemNumber: number;
    authorAssociation: string;
    headRepoIsFork: boolean;
    reason: "BODY" | "BRANCH" | "CONTENT";
    matchedTerms: string[];
    taskId: string;
  };

  async function list() {
    const { body } = await call<Suggestion[]>("/api/projects/1/link-suggestions");
    if (!body.success) throw new Error("실패 응답");
    return body.data;
  }

  it("추천 3건을 주고, 외부 기여자의 포크 PR을 구분한다", async () => {
    const data = await list();
    expect(data).toHaveLength(3);
    const outside = data.find((s) => s.authorAssociation === "NONE")!;
    expect(outside.headRepoIsFork).toBe(true);
    expect(outside.reason).toBe("BODY");
    expect(outside.matchedTerms).toEqual([]);
  });

  it("내용 기반 추천(12회차 B)은 CONTENT와 근거 낱말을 주고, 수락하면 같은 방식으로 매핑된다", async () => {
    const content = (await list()).find((s) => s.reason === "CONTENT")!;
    expect(content.matchedTerms).toEqual(["진행률", "차트"]);

    const { status, body } = await call<TaskGithubLink>(
      `/api/projects/1/link-suggestions/${content.id}/accept`,
      { method: "POST" }
    );
    expect(status).toBe(201);
    if (!body.success) throw new Error("실패 응답");
    expect(body.data).toMatchObject({ taskId: content.taskId, itemType: "pr", githubItemNumber: 41 });
  });

  it("수락하면 매핑을 만들고 추천 목록에서 뺀다", async () => {
    const [first] = await list();
    const { status, body } = await call<TaskGithubLink>(
      `/api/projects/1/link-suggestions/${first.id}/accept`,
      { method: "POST" }
    );
    expect(status).toBe(201);
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.taskId).toBe(first.taskId);
    expect(body.data.itemType).toBe("pr");
    expect(body.data.githubItemNumber).toBe(first.githubItemNumber);

    expect((await list()).map((s) => s.id)).not.toContain(first.id);
    const links = await call<TaskGithubLink[]>("/api/projects/1/github-links");
    if (!links.body.success) throw new Error("실패 응답");
    expect(links.body.data.some((l) => l.id === body.data.id)).toBe(true);
  });

  it("그 사이 같은 PR이 수동으로 매핑됐으면 LINK_ALREADY_EXISTS이고 추천은 빠진다", async () => {
    const outside = (await list()).find((s) => s.githubItemNumber === 27)!;
    await call("/api/tasks/t2-2/github-links", json("POST", { itemType: "pr", githubItemNumber: 27 }));

    const { status, body } = await call(`/api/projects/1/link-suggestions/${outside.id}/accept`, {
      method: "POST",
    });
    expect(status).toBe(409);
    if (body.success) throw new Error("성공하면 안 됨");
    expect(body.errorCode).toBe("LINK_ALREADY_EXISTS");
    expect((await list()).map((s) => s.id)).not.toContain(outside.id);
  });

  it("무시하면 목록에서 빠지고, 없는 추천은 NOT_FOUND다", async () => {
    const [first] = await list();
    const dismissed = await call(`/api/projects/1/link-suggestions/${first.id}/dismiss`, {
      method: "POST",
    });
    expect(dismissed.status).toBe(200);
    expect((await list()).map((s) => s.id)).not.toContain(first.id);

    const again = await call(`/api/projects/1/link-suggestions/${first.id}/dismiss`, {
      method: "POST",
    });
    expect(again.status).toBe(404);
    if (again.body.success) throw new Error("성공하면 안 됨");
    expect(again.body.errorCode).toBe("NOT_FOUND");
  });
});

describe("프로젝트 수정 검증 순서 (목업)", () => {
  it("저장소 이름이 잘못되면 함께 보낸 웹훅도 저장하지 않는다", async () => {
    const res = await call(
      "/api/projects/1",
      json("PATCH", {
        discordWebhookUrl: "https://discord.com/api/webhooks/1/token",
        repositoryFullName: "잘못된 이름",
      })
    );
    expect(res.status).toBe(400);

    const send = await call("/api/projects/1/discord-summaries", json("POST", {}));
    expect(send.status).toBe(400);
    expect(!send.body.success && send.body.errorCode).toBe("DISCORD_WEBHOOK_NOT_CONFIGURED");
  });
});

describe("repository-task-drafts (팀원 B 10주차, 협의 전 초안)", () => {
  const DRAFT = "/api/projects/4/repository-task-drafts";
  const APPLY = `${DRAFT}/apply`;
  const tree = [
    {
      title: " 문서 구조 정리 ",
      issueNumbers: [3],
      children: [{ title: "검색 기능", issueNumbers: [5], children: [] }],
    },
    { title: "배포 자동화", issueNumbers: [], children: [] },
  ];
  const applyBody = { repositoryFullName: "creative-semester26/docs-site", tasks: tree };

  it("연결 저장소의 README·열린 Issue로 만든 초안을 저장 없이 돌려준다", async () => {
    const { status, body } = await call<RepositoryTaskDraft>(DRAFT, json("POST", {}));

    expect(status).toBe(200);
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.repositoryFullName).toBe("creative-semester26/docs-site");
    expect(body.data.tasks.length).toBeGreaterThan(0);
    const numbers = new Set(body.data.issues.map((issue) => issue.number));
    const walk = (nodes: RepositoryTaskDraft["tasks"]): number[] =>
      nodes.flatMap((n) => [...n.issueNumbers, ...walk(n.children)]);
    walk(body.data.tasks).forEach((n) => expect(numbers.has(n)).toBe(true));
    expect(body.data.issues.some((issue) => !issue.mapped)).toBe(true);
    expect(await listTasks("4")).toHaveLength(0);
  });

  it("Task가 있는 프로젝트도 초안은 만들 수 있다", async () => {
    const { status } = await call(
      "/api/projects/1/repository-task-drafts",
      json("POST", {})
    );
    expect(status).toBe(200);
  });

  it("저장소가 없으면 404 NOT_FOUND", async () => {
    const { status, body } = await call(
      "/api/projects/2/repository-task-drafts",
      json("POST", {})
    );
    expect(status).toBe(404);
    expect(!body.success && body.errorCode).toBe("NOT_FOUND");
  });

  it("문서 목록: 프로젝트 4는 docs-site 문서 4개를 얕은 경로순으로 준다", async () => {
    const { status, body } = await call<RepositoryDocumentList>(`${DRAFT}/documents`);
    expect(status).toBe(200);
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.files.map((f) => f.path)).toEqual([
      "CONTRIBUTING.md",
      "docs/plan.md",
      "notes/meeting.txt",
      "docs/guide/setup.md",
    ]);
    expect(body.data.truncated).toBe(false);
    expect(body.data.omittedFileCount).toBe(0);
  });

  it("문서를 고르면 읽은 문서와 건너뛴 문서를 함께 준다", async () => {
    const { body } = await call<RepositoryTaskDraft>(
      DRAFT,
      json("POST", { documentPaths: ["docs/plan.md", "docs/missing.md"] })
    );
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.documents?.map((d) => d.path)).toEqual(["docs/plan.md"]);
    expect(body.data.skippedDocuments).toEqual([{ path: "docs/missing.md", reason: "NOT_FOUND" }]);
  });

  it("문서를 고르지 않으면 documents 필드가 없다", async () => {
    const { body } = await call<RepositoryTaskDraft>(DRAFT, { method: "POST" });
    if (!body.success) throw new Error("실패 응답");
    expect(body.data).not.toHaveProperty("documents");
    expect(body.data).not.toHaveProperty("skippedDocuments");
  });

  it("README를 고르면 서버처럼 DUPLICATE_README로 건너뛴다", async () => {
    const { body } = await call<RepositoryTaskDraft>(
      DRAFT,
      json("POST", { documentPaths: ["README.md"] })
    );
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.skippedDocuments).toEqual([{ path: "README.md", reason: "DUPLICATE_README" }]);
  });

  it("본문이 JSON이 아니면 400 VALIDATION_ERROR", async () => {
    const { status, body } = await call(DRAFT, { method: "POST", body: "{not json" });
    expect(status).toBe(400);
    expect(!body.success && body.errorCode).toBe("VALIDATION_ERROR");
  });

  it("문서 4개는 400", async () => {
    const { status, body } = await call(
      DRAFT,
      json("POST", { documentPaths: ["a.md", "b.md", "c.md", "d.md"] })
    );
    expect(status).toBe(400);
    expect(!body.success && body.message).toBe("분석에 추가할 문서는 최대 3개까지 고를 수 있습니다.");
  });

  it("고친 트리를 Task와 Issue 매핑으로 저장하고, 다시 보내면 409 TASK_TREE_NOT_EMPTY", async () => {
    const { status, body } = await call<AppliedRepositoryTaskDraft>(
      APPLY,
      json("POST", applyBody)
    );

    expect(status).toBe(201);
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.createdTaskCount).toBe(3);
    expect(body.data.createdLinkCount).toBe(2);
    expect(body.data.tasks[0].title).toBe("문서 구조 정리");
    expect(body.data.tasks[0].id).toBeTruthy();
    expect(await listTasks("4")).toHaveLength(3);
    const links = await call<TaskGithubLink[]>("/api/projects/4/github-links");
    if (!links.body.success) throw new Error("실패 응답");
    expect(links.body.data.map((l) => l.githubItemNumber).sort()).toEqual([3, 5]);
    expect(links.body.data[0].githubState).toBe("OPEN");

    const again = await call(APPLY, json("POST", applyBody));
    expect(again.status).toBe(409);
    expect(!again.body.success && again.body.errorCode).toBe("TASK_TREE_NOT_EMPTY");
  });

  it("연결 저장소와 다르면 409 REPOSITORY_MISMATCH", async () => {
    const { status, body } = await call(
      APPLY,
      json("POST", { ...applyBody, repositoryFullName: "other/repo" })
    );
    expect(status).toBe(409);
    expect(!body.success && body.errorCode).toBe("REPOSITORY_MISMATCH");
  });

  it("저장소 이름은 대소문자를 구분하지 않는다", async () => {
    const { status } = await call(
      APPLY,
      json("POST", { ...applyBody, repositoryFullName: "Creative-Semester26/Docs-Site" })
    );
    expect(status).toBe(201);
  });

  it.each([
    ["빈 트리", { tasks: [] }, "VALIDATION_ERROR"],
    ["공백 제목", { tasks: [{ title: "  ", issueNumbers: [], children: [] }] }, "VALIDATION_ERROR"],
    [
      "201자 제목",
      { tasks: [{ title: "a".repeat(201), issueNumbers: [], children: [] }] },
      "VALIDATION_ERROR",
    ],
    [
      "같은 Issue 두 번",
      {
        tasks: [
          { title: "a", issueNumbers: [3], children: [] },
          { title: "b", issueNumbers: [3], children: [] },
        ],
      },
      "VALIDATION_ERROR",
    ],
  ])("%s는 400 %s", async (_label, patch, code) => {
    const { status, body } = await call(APPLY, json("POST", { ...applyBody, ...patch }));
    expect(status).toBe(400);
    expect(!body.success && body.errorCode).toBe(code);
    expect(await listTasks("4")).toHaveLength(0);
  });

  it("6단계는 400 TASK_TREE_TOO_DEEP", async () => {
    type Node = { title: string; issueNumbers: number[]; children: Node[] };
    let node: Node = { title: "6", issueNumbers: [], children: [] };
    for (let depth = 5; depth >= 1; depth--) {
      node = { title: String(depth), issueNumbers: [], children: [node] };
    }
    const { status, body } = await call(APPLY, json("POST", { ...applyBody, tasks: [node] }));
    expect(status).toBe(400);
    expect(!body.success && body.errorCode).toBe("TASK_TREE_TOO_DEEP");
  });
});

describe("새 프로젝트 만들기 마법사 (팀원 A 12회차, Issue #17)", () => {
  it("GET /github/repos는 프로젝트 없이 내 저장소 목록을 준다", async () => {
    const { status, body } = await call<Repository[]>("/api/github/repos");

    expect(status).toBe(200);
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.length).toBeGreaterThan(0);
    expect(body.data[0]).toHaveProperty("fullName");
  });

  async function createConnectedProject(): Promise<string> {
    const created = await call<Project>("/api/projects", json("POST", { name: "temp", description: "" }));
    if (!created.body.success) throw new Error("실패 응답");
    const id = created.body.data.id;
    const repos = await call<Repository[]>("/api/github/repos");
    if (!repos.body.success) throw new Error("실패 응답");
    const readable = repos.body.data.find((repo) => repo.permissions.pull)!;
    await call<RepositoryConnection>(
      `/api/projects/${id}/github/repository`,
      json("PUT", { repositoryFullName: readable.fullName })
    );
    return id;
  }

  it("description-drafts는 연결 저장소로 제목·설명 초안을 주고 저장하지 않는다", async () => {
    const id = await createConnectedProject();

    const { status, body } = await call<{
      name: string;
      description: string;
      readme: { path: string } | null;
      skippedDocuments: Array<{ path: string; reason: string }>;
    }>(`/api/projects/${id}/description-drafts`, json("POST", { documentPaths: ["docs/none.md"] }));

    expect(status).toBe(200);
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.name).toBeTruthy();
    expect(body.data.description).toBeTruthy();
    expect(body.data.readme?.path).toBe("README.md");
    expect(body.data.skippedDocuments).toEqual([{ path: "docs/none.md", reason: "NOT_FOUND" }]);
    const project = await call<Project>(`/api/projects/${id}`);
    if (!project.body.success) throw new Error("실패 응답");
    expect(project.body.data.name).toBe("temp");
  });

  it("description-drafts는 저장소가 없으면 404, 문서를 4개 이상 고르면 400", async () => {
    const created = await call<Project>("/api/projects", json("POST", { name: "no-repo", description: "" }));
    if (!created.body.success) throw new Error("실패 응답");

    const noRepo = await call(`/api/projects/${created.body.data.id}/description-drafts`, { method: "POST" });
    expect(noRepo.status).toBe(404);

    const invalid = await call(
      `/api/projects/${created.body.data.id}/description-drafts`,
      json("POST", { documentPaths: ["a.md", "b.md", "c.md", "d.md"] })
    );
    expect(invalid.status).toBe(400);
  });

  it("팀원 초대: 가입 사용자는 201로 추가되고 목록에 나온다. 없는 아이디·중복은 거부한다", async () => {
    const created = await call<Project>("/api/projects", json("POST", { name: "team", description: "" }));
    if (!created.body.success) throw new Error("실패 응답");
    const id = created.body.data.id;

    const added = await call<{ role: string; user: { githubLogin: string } }>(
      `/api/projects/${id}/members`,
      json("POST", { githubLogin: "New-Teammate", role: "ADMIN" })
    );
    expect(added.status).toBe(201);
    if (!added.body.success) throw new Error("실패 응답");
    expect(added.body.data).toMatchObject({ role: "ADMIN", user: { githubLogin: "new-teammate" } });

    const list = await call<Array<{ user: { githubLogin: string | null } }>>(`/api/projects/${id}/members`);
    if (!list.body.success) throw new Error("실패 응답");
    expect(list.body.data.some((m) => m.user.githubLogin === "new-teammate")).toBe(true);

    const duplicate = await call(`/api/projects/${id}/members`, json("POST", { githubLogin: "new-teammate" }));
    expect(duplicate.status).toBe(409);
    expect(duplicate.body).toMatchObject({ errorCode: "PROJECT_MEMBER_ALREADY_EXISTS" });

    const unknown = await call(`/api/projects/${id}/members`, json("POST", { githubLogin: "nobody-here" }));
    expect(unknown.status).toBe(404);
    expect(unknown.body).toMatchObject({ errorCode: "USER_NOT_FOUND" });

    const owner = await call(`/api/projects/${id}/members`, json("POST", { githubLogin: "design-lead", role: "OWNER" }));
    expect(owner.status).toBe(400);
  });
});
