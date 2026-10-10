import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { setupServer } from "msw/node";
import { handlers } from "@/mocks/handlers";
import { resetDb } from "@/mocks/db";
import type { ApiResponse } from "@/lib/api";

/**
 * 목 API가 팀원 B의 3주차 명세대로 동작하는지 확인한다.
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

describe("진행률 조회 (명세 ⑨)", () => {
  it("전체 진행률 정수와 Task별 진행률을 함께 내려준다", async () => {
    const { body } = await call<{
      projectProgress: number;
      tasks: Array<{ taskId: string; progressRate: number }>;
    }>("/api/projects/1/progress");

    expect(body.success).toBe(true);
    if (!body.success) return;
    expect(Number.isInteger(body.data.projectProgress)).toBe(true);
    expect(body.data.tasks.length).toBeGreaterThan(0);
    expect(body.data.tasks[0]).toHaveProperty("taskId");
    expect(body.data.tasks[0]).toHaveProperty("progressRate");
  });

  it("없는 프로젝트는 PROJECT_NOT_FOUND 404", async () => {
    const { status, body } = await call("/api/projects/none/progress");
    expect(status).toBe(404);
    expect(body.success).toBe(false);
    if (body.success) return;
    expect(body.errorCode).toBe("PROJECT_NOT_FOUND");
  });
});

describe("Repository 목록 (명세 ①)", () => {
  it("per_page로 페이지를 나눈다", async () => {
    const { body } = await call<unknown[]>(
      "/api/projects/1/github/repos?page=1&per_page=2"
    );
    expect(body.success && body.data).toHaveLength(2);

    const second = await call<unknown[]>(
      "/api/projects/1/github/repos?page=2&per_page=2"
    );
    expect(second.body.success && second.body.data).toHaveLength(1);
  });

  it("응답 항목은 id·fullName·private을 가진다", async () => {
    const { body } = await call<
      Array<{ id: number; fullName: string; private: boolean }>
    >("/api/projects/1/github/repos");
    if (!body.success) throw new Error("실패 응답");
    expect(typeof body.data[0].id).toBe("number");
    expect(body.data[0].fullName).toContain("/");
    expect(typeof body.data[0].private).toBe("boolean");
  });
});

describe("Repository 연결 (명세 ②)", () => {
  it("이미 연결되어 있으면 REPO_ALREADY_LINKED 409", async () => {
    const { status, body } = await call("/api/projects/1/github/repo-links", {
      method: "POST",
      body: JSON.stringify({
        githubRepoId: 918_233_402,
        repositoryFullName: "creative-semester26/backend",
      }),
    });
    expect(status).toBe(409);
    expect(body.success === false && body.errorCode).toBe("REPO_ALREADY_LINKED");
  });

  it("해제 후에는 다시 연결할 수 있다", async () => {
    await call("/api/projects/1/github/repo-links", { method: "DELETE" });
    const { body } = await call<{ repositoryFullName: string }>(
      "/api/projects/1/github/repo-links",
      {
        method: "POST",
        body: JSON.stringify({
          githubRepoId: 918_233_402,
          repositoryFullName: "creative-semester26/backend",
        }),
      }
    );
    expect(body.success && body.data.repositoryFullName).toBe(
      "creative-semester26/backend"
    );
  });
});

describe("Issue / PR 목록 (명세 ③④)", () => {
  it("Repository가 연결되지 않은 프로젝트는 REPO_NOT_LINKED", async () => {
    const { status, body } = await call("/api/projects/2/github/issues");
    expect(status).toBe(400);
    expect(body.success === false && body.errorCode).toBe("REPO_NOT_LINKED");
  });

  it("PR 목록의 state 기본값은 open이다", async () => {
    const { body } = await call<Array<{ state: string }>>(
      "/api/projects/1/github/pulls"
    );
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.every((item) => item.state === "open")).toBe(true);
  });

  it("state=all이면 병합된 PR도 함께 온다", async () => {
    const { body } = await call<Array<{ state: string }>>(
      "/api/projects/1/github/pulls?state=all"
    );
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.some((item) => item.state === "merged")).toBe(true);
  });

  it("labels로 필터링한다", async () => {
    const { body } = await call<Array<{ labels: string[] }>>(
      "/api/projects/1/github/issues?labels=a11y"
    );
    if (!body.success) throw new Error("실패 응답");
    expect(body.data).toHaveLength(1);
    expect(body.data[0].labels).toContain("a11y");
  });
});

describe("Task-Issue/PR 매핑 (명세 ⑦⑧)", () => {
  it("Task id와 항목 번호로 매핑을 등록한다", async () => {
    const { body } = await call<{ taskId: string; githubState: string }>(
      "/api/tasks/t1-2/github-links",
      {
        method: "POST",
        body: JSON.stringify({ itemType: "issue", githubItemNumber: 24 }),
      }
    );
    expect(body.success && body.data.taskId).toBe("t1-2");
    expect(body.success && body.data.githubState).toBe("open");
  });

  it("없는 Task면 TASK_NOT_FOUND 404", async () => {
    const { status, body } = await call("/api/tasks/nope/github-links", {
      method: "POST",
      body: JSON.stringify({ itemType: "issue", githubItemNumber: 24 }),
    });
    expect(status).toBe(404);
    expect(body.success === false && body.errorCode).toBe("TASK_NOT_FOUND");
  });

  it("GitHub에 없는 번호면 GITHUB_ITEM_NOT_FOUND 404", async () => {
    const { status, body } = await call("/api/tasks/t1-2/github-links", {
      method: "POST",
      body: JSON.stringify({ itemType: "issue", githubItemNumber: 9999 }),
    });
    expect(status).toBe(404);
    expect(body.success === false && body.errorCode).toBe("GITHUB_ITEM_NOT_FOUND");
  });

  it("이미 매핑된 항목이면 LINK_ALREADY_EXISTS 409", async () => {
    // PR #12는 초기 데이터에서 t1-1에 매핑되어 있다.
    const { status, body } = await call("/api/tasks/t1-2/github-links", {
      method: "POST",
      body: JSON.stringify({ itemType: "pr", githubItemNumber: 12 }),
    });
    expect(status).toBe(409);
    expect(body.success === false && body.errorCode).toBe("LINK_ALREADY_EXISTS");
  });

  it("Task에 매핑된 항목만 조회한다", async () => {
    const { body } = await call<Array<{ githubItemNumber: number }>>(
      "/api/tasks/t1-1/github-links"
    );
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.map((link) => link.githubItemNumber)).toEqual([12]);
  });
});

describe("동기화 (명세 ⑤)", () => {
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
    // t3-1은 '완료', t2-1도 '완료' 상태이므로 갱신 대상은 없다.
    // PR #30(open)을 닫힌 상태로 바꾸는 대신, 미완료 Task에 병합된 PR을 새로 매핑해 확인한다.
    await call("/api/tasks/t3-2/github-links", {
      method: "POST",
      body: JSON.stringify({ itemType: "pr", githubItemNumber: 21 }),
    });
    // #21은 이미 t2-1에 매핑되어 있으므로 위 요청은 409다. 대신 매핑을 해제한 뒤 다시 건다.
    const links = await call<Array<{ id: string; githubItemNumber: number }>>(
      "/api/projects/1/github-links"
    );
    if (!links.body.success) throw new Error("실패 응답");
    const linkFor21 = links.body.data.find((l) => l.githubItemNumber === 21)!;
    await call(`/api/projects/1/github-links/${linkFor21.id}`, {
      method: "DELETE",
    });
    await call("/api/tasks/t3-2/github-links", {
      method: "POST",
      body: JSON.stringify({ itemType: "pr", githubItemNumber: 21 }),
    });

    const { body } = await call<{ updatedTaskCount: number }>(
      "/api/projects/1/syncs",
      { method: "POST" }
    );
    if (!body.success) throw new Error("실패 응답");
    expect(body.data.updatedTaskCount).toBe(1);

    const tasks = await call<Array<{ id: string; status: string }>>(
      "/api/projects/1/tasks"
    );
    if (!tasks.body.success) throw new Error("실패 응답");
    expect(tasks.body.data.find((t) => t.id === "t3-2")?.status).toBe("완료");
  });

  it("Repository 미연결이면 REPO_NOT_LINKED", async () => {
    const { body } = await call("/api/projects/2/syncs", { method: "POST" });
    expect(body.success === false && body.errorCode).toBe("REPO_NOT_LINKED");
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

describe("팀원 현황", () => {
  it("담당 건수·완료율을 Task 데이터에서 산출해 내려준다", async () => {
    const { body } = await call<
      Array<{ name: string; assignedCount: number; completionRate: number }>
    >("/api/projects/1/members");
    if (!body.success) throw new Error("실패 응답");

    const 김도현 = body.data.find((m) => m.name === "김도현");
    // mock Task 기준 김도현의 리프는 t1-1·t1-2 두 건이고 둘 다 완료다.
    expect(김도현).toMatchObject({ assignedCount: 2, completionRate: 100 });
    // 합계가 리프 Task 수(9건)를 넘지 않는다 = 상위 Task를 중복해서 세지 않는다.
    const total = body.data.reduce((sum, m) => sum + m.assignedCount, 0);
    expect(total).toBe(9);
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
    const { body } = await call<Array<{ id: string; parentId: string | null; title: string }>>(
      "/api/projects/2/tasks"
    );
    if (!body.success) throw new Error("실패 응답");
    const parent = body.data.find((t) => t.title === "회원 인증");
    const child = body.data.find((t) => t.title === "GitHub OAuth 로그인");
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
