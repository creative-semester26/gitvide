import { http } from "msw";
import { db } from "@/mocks/db";
import { ok, fail } from "@/mocks/response";
import type { GithubItem, GithubItemType } from "@/lib/domains/github";
import type { GeneratedTaskNode, TaskStatus } from "@/lib/domains/task";

/**
 * 목 API 경로와 응답 형태는 팀원 B가 3주차에 확정한 명세를 따른다.
 * 실제 API로 교체할 때 화면 코드를 고치지 않아도 되도록 여기서 미리 맞춰 둔다.
 *
 * 명세에 없어 프론트에서 추가로 요청할 엔드포인트는 [요청 예정] 주석으로 표시했다.
 * AI Task 생성은 4주차에 팀원 B 구현(즉시 저장)으로 확정되어 그 계약을 따른다.
 */

const DEFAULT_PER_PAGE = 30;
const MAX_PER_PAGE = 100;

/** page/per_page 쿼리를 명세 기본값(1, 30, 최대 100)으로 정규화한다. */
function paginate<T>(items: T[], url: URL): T[] {
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
  const requested = Number(url.searchParams.get("per_page")) || DEFAULT_PER_PAGE;
  const perPage = Math.min(Math.max(1, requested), MAX_PER_PAGE);
  const start = (page - 1) * perPage;
  return items.slice(start, start + perPage);
}

/** state·assignee·labels 필터. state를 주지 않으면 fallback 값을 쓴다. */
function filterItems(
  items: GithubItem[],
  url: URL,
  fallbackState: "all" | "open"
): GithubItem[] {
  const state = url.searchParams.get("state") ?? fallbackState;
  const assignee = url.searchParams.get("assignee");
  const labels = url.searchParams.get("labels");

  return items.filter((item) => {
    if (state !== "all" && item.state !== state) return false;
    if (assignee && item.assignee !== assignee) return false;
    if (labels) {
      const wanted = labels.split(",").map((label) => label.trim());
      if (!wanted.every((label) => item.labels.includes(label))) return false;
    }
    return true;
  });
}

export const handlers = [
  // --- Auth ---
  // 실제 GitHub OAuth 연동은 팀원 A 담당. 화면이 로그인 이후 흐름으로 넘어갈 수 있도록
  // 항상 성공하는 목업만 둔다. 세션/토큰 발급은 팀원 A의 실제 백엔드 영역이라 범위 밖이다.
  http.post("*/api/auth/login", async () => {
    return ok({
      user: { name: "testuser", avatarUrl: null as string | null },
    });
  }),

  // 실제 백엔드는 Refresh 쿠키를 검증·회전하고 새 Access 토큰을 준다(팀원 A).
  // 목 API는 인증을 검사하지 않으므로 항상 발급만 해 /auth/callback 흐름을 확인할 수 있게 한다.
  http.post("*/api/auth/refresh", () => {
    return ok({ accessToken: "mock-access-token" });
  }),

  // 서버 세션/토큰 무효화는 팀원 A 담당. 화면이 로그아웃 흐름을 탈 수 있도록
  // 항상 성공하는 목업만 둔다.
  http.post("*/api/auth/logout", async () => {
    return ok(null);
  }),

  // --- Projects ---
  http.get("*/api/projects", () => {
    return ok(db.projects.list());
  }),

  http.post("*/api/projects", async ({ request }) => {
    const body = (await request.json()) as { name?: string; description?: string };
    if (!body.name?.trim()) {
      return fail("VALIDATION_ERROR", "프로젝트 이름을 입력해주세요");
    }
    const project = db.projects.create({
      name: body.name.trim(),
      description: body.description?.trim() ?? "",
    });
    return ok(project, "프로젝트를 생성했어요");
  }),

  http.get("*/api/projects/:id", ({ params }) => {
    const project = db.projects.get(params.id as string);
    if (!project) return fail("PROJECT_NOT_FOUND", "프로젝트를 찾을 수 없어요", 404);
    return ok(project);
  }),

  http.patch("*/api/projects/:id", async ({ params, request }) => {
    const projectId = params.id as string;
    const body = (await request.json()) as { name?: string; description?: string };
    if (body.name !== undefined && !body.name.trim()) {
      return fail("VALIDATION_ERROR", "프로젝트 이름을 입력해주세요");
    }
    const patch: { name?: string; description?: string } = {};
    if (body.name !== undefined) patch.name = body.name.trim();
    if (body.description !== undefined) patch.description = body.description.trim();
    const project = db.projects.update(projectId, patch);
    if (!project) return fail("PROJECT_NOT_FOUND", "프로젝트를 찾을 수 없어요", 404);
    return ok(project, "프로젝트를 수정했어요");
  }),

  http.delete("*/api/projects/:id", ({ params }) => {
    const removed = db.projects.remove(params.id as string);
    if (!removed) return fail("PROJECT_NOT_FOUND", "프로젝트를 찾을 수 없어요", 404);
    return ok(null, "프로젝트를 삭제했어요");
  }),

  // 진행률 조회 (B 명세 ⑨). Dashboard는 프론트 계산 대신 이 값을 사용한다.
  http.get("*/api/projects/:id/progress", ({ params }) => {
    const projectId = params.id as string;
    if (!db.projects.get(projectId)) {
      return fail("PROJECT_NOT_FOUND", "프로젝트를 찾을 수 없어요", 404);
    }
    return ok(db.projects.progress(projectId));
  }),

  // --- Tasks ---
  // Task CRUD 경로는 팀원 A 담당이며 아직 확정 전이라 기존 경로를 유지한다.
  http.get("*/api/projects/:id/tasks", ({ params }) => {
    return ok(db.tasks.listFlat(params.id as string));
  }),

  http.post("*/api/projects/:id/tasks", async ({ params, request }) => {
    const projectId = params.id as string;
    const body = (await request.json()) as {
      title?: string;
      assignee?: string;
      status?: TaskStatus;
      parentId?: string | null;
      linkedIssue?: string;
    };
    if (!body.title?.trim()) {
      return fail("VALIDATION_ERROR", "Task 제목을 입력해주세요");
    }
    const task = db.tasks.create(projectId, {
      title: body.title.trim(),
      assignee: body.assignee ?? "",
      status: body.status,
      parentId: body.parentId ?? null,
      linkedIssue: body.linkedIssue,
    });
    return ok(task, "Task를 추가했어요");
  }),

  http.patch("*/api/projects/:id/tasks/:taskId", async ({ params, request }) => {
    const projectId = params.id as string;
    const taskId = params.taskId as string;
    const patch = (await request.json()) as Record<string, unknown>;
    const task = db.tasks.update(projectId, taskId, patch);
    if (!task) return fail("TASK_NOT_FOUND", "Task를 찾을 수 없어요", 404);
    return ok(task, "Task를 수정했어요");
  }),

  http.delete("*/api/projects/:id/tasks/:taskId", ({ params }) => {
    const projectId = params.id as string;
    const taskId = params.taskId as string;
    db.tasks.remove(projectId, taskId);
    return ok(null, "Task를 삭제했어요");
  }),

  // AI Task 생성 (팀원 B 구현 기준, 4주차 확정). 호출 즉시 트리 전체를 저장하고
  // 제목·하위 구조만 돌려준다. 실제 서버는 트리를 한 트랜잭션으로 저장해 부분 저장이 없다.
  http.post("*/api/projects/:id/task-generations", async ({ params, request }) => {
    const projectId = params.id as string;
    const body = (await request.json()) as { description?: string };
    if (!body.description?.trim()) {
      return fail("VALIDATION_ERROR", "프로젝트 설명을 입력해 주세요.");
    }
    if (!db.projects.get(projectId)) {
      return fail("PROJECT_NOT_FOUND", "프로젝트를 찾을 수 없어요", 404);
    }
    const save = (node: GeneratedTaskNode, parentId: string | null) => {
      const task = db.tasks.create(projectId, { title: node.title, assignee: "", parentId });
      node.children.forEach((child) => save(child, task.id));
    };
    mockGeneratedTasks.forEach((node) => save(node, null));
    return ok({ tasks: mockGeneratedTasks });
  }),

  // --- Members ---
  // 현재 팀 구성은 프로젝트와 무관하게 고정 4인이므로 프로젝트 비종속 경로로도 제공한다.
  http.get("*/api/members", () => {
    return ok(db.members.list());
  }),

  http.get("*/api/projects/:id/members", ({ params }) => {
    const projectId = params.id as string;
    if (!db.projects.get(projectId)) {
      return fail("PROJECT_NOT_FOUND", "프로젝트를 찾을 수 없어요", 404);
    }
    return ok(db.members.listByProject(projectId));
  }),

  // --- GitHub (B 명세 ①~⑧, ⑥은 명세 문서에서 확인 불가 — 팀원 B에게 확인 필요) ---
  // ① 연결 가능한 Repository 목록
  http.get("*/api/projects/:id/github/repos", ({ params, request }) => {
    if (!db.projects.get(params.id as string)) {
      return fail("PROJECT_NOT_FOUND", "프로젝트를 찾을 수 없어요", 404);
    }
    const url = new URL(request.url);
    return ok(paginate(db.github.listRepositories(), url));
  }),

  // ② 선택한 Repository를 프로젝트에 연결
  http.post("*/api/projects/:id/github/repo-links", async ({ params, request }) => {
    const projectId = params.id as string;
    if (!db.projects.get(projectId)) {
      return fail("PROJECT_NOT_FOUND", "프로젝트를 찾을 수 없어요", 404);
    }
    if (db.github.getRepoLink(projectId)) {
      return fail("REPO_ALREADY_LINKED", "이미 연결된 Repository가 있어요", 409);
    }
    const body = (await request.json()) as {
      githubRepoId?: number;
      repositoryFullName?: string;
    };
    if (!body.githubRepoId || !body.repositoryFullName) {
      return fail("VALIDATION_ERROR", "Repository 정보가 올바르지 않아요");
    }
    const link = db.github.linkRepo(projectId, {
      githubRepoId: body.githubRepoId,
      repositoryFullName: body.repositoryFullName,
    });
    return ok(link, "Repository를 연결했어요");
  }),

  // [요청 예정] 연결 상태 조회·해제. 화면 복원과 연결 변경에 필요하지만 명세에는 없다.
  http.get("*/api/projects/:id/github/repo-links", ({ params }) => {
    return ok(db.github.getRepoLink(params.id as string) ?? null);
  }),

  http.delete("*/api/projects/:id/github/repo-links", ({ params }) => {
    db.github.unlinkRepo(params.id as string);
    return ok(null, "Repository 연결을 해제했어요");
  }),

  // ③ Issue 목록 (PR 제외)
  http.get("*/api/projects/:id/github/issues", ({ params, request }) => {
    const projectId = params.id as string;
    if (!db.github.getRepoLink(projectId)) {
      return fail("REPO_NOT_LINKED", "연결된 Repository가 없어요");
    }
    const url = new URL(request.url);
    const filtered = filterItems(db.github.listIssues(projectId), url, "all");
    return ok(paginate(filtered, url));
  }),

  // ④ PR 목록 (명세상 state 기본값은 open)
  http.get("*/api/projects/:id/github/pulls", ({ params, request }) => {
    const projectId = params.id as string;
    if (!db.github.getRepoLink(projectId)) {
      return fail("REPO_NOT_LINKED", "연결된 Repository가 없어요");
    }
    const url = new URL(request.url);
    const filtered = filterItems(db.github.listPulls(projectId), url, "open");
    return ok(paginate(filtered, url));
  }),

  // ⑤ 동기화 실행
  http.post("*/api/projects/:id/syncs", async ({ params }) => {
    const projectId = params.id as string;
    if (!db.github.getRepoLink(projectId)) {
      return fail("REPO_NOT_LINKED", "연결된 Repository가 없어요");
    }
    // 실제 동기화는 GitHub 호출이 있어 즉시 끝나지 않는다. 버튼의 진행 중 상태를
    // 확인할 수 있도록 지연을 준다.
    await new Promise((resolve) => setTimeout(resolve, 600));
    return ok(db.github.sync(projectId), "GitHub 활동을 최신 상태로 동기화했어요");
  }),

  // ⑦ Task-Issue/PR 매핑 등록
  http.post("*/api/tasks/:taskId/github-links", async ({ params, request }) => {
    const taskId = params.taskId as string;
    const projectId = db.tasks.findProjectByTask(taskId);
    if (!projectId) return fail("TASK_NOT_FOUND", "Task를 찾을 수 없어요", 404);

    const body = (await request.json()) as {
      itemType?: GithubItemType;
      githubItemNumber?: number;
    };
    const itemType = body.itemType;
    const number = body.githubItemNumber;
    if (!itemType || typeof number !== "number") {
      return fail("VALIDATION_ERROR", "매핑할 항목 정보가 올바르지 않아요");
    }
    if (!db.github.findItem(projectId, itemType, number)) {
      return fail(
        "GITHUB_ITEM_NOT_FOUND",
        "GitHub에서 해당 항목을 찾지 못했어요",
        404
      );
    }
    if (db.github.findLink(projectId, itemType, number)) {
      return fail("LINK_ALREADY_EXISTS", "이미 매핑된 항목이에요", 409);
    }

    const link = db.github.createLink(projectId, {
      taskId,
      itemType,
      githubItemNumber: number,
    });
    return ok(link, "Task에 매핑했어요");
  }),

  // ⑧ Task에 매핑된 Issue/PR 목록
  http.get("*/api/tasks/:taskId/github-links", ({ params }) => {
    const taskId = params.taskId as string;
    const projectId = db.tasks.findProjectByTask(taskId);
    if (!projectId) return fail("TASK_NOT_FOUND", "Task를 찾을 수 없어요", 404);
    return ok(db.github.listLinksByTask(projectId, taskId));
  }),

  // [요청 예정] 프로젝트 전체 매핑 조회. Issue 목록 화면이 Task별로 N번 호출하지 않으려면 필요하다.
  http.get("*/api/projects/:id/github-links", ({ params }) => {
    return ok(db.github.listLinks(params.id as string));
  }),

  // [요청 예정] 매핑 해제. 화면에 해제 동작이 있으나 명세에는 없다.
  http.delete("*/api/projects/:id/github-links/:linkId", ({ params }) => {
    const removed = db.github.removeLink(
      params.id as string,
      params.linkId as string
    );
    if (!removed) return fail("LINK_NOT_FOUND", "매핑을 찾을 수 없어요", 404);
    return ok(null, "매핑을 해제했어요");
  }),
];

/**
 * 시연용 목업 AI 생성 결과. 실제 서버는 OpenAI Structured Outputs로
 * { title, children } 재귀 구조를 만든다(팀원 B 구현).
 */
const mockGeneratedTasks: GeneratedTaskNode[] = [
  {
    title: "회원 인증",
    children: [
      { title: "GitHub OAuth 로그인", children: [] },
      { title: "JWT 토큰 발급/갱신", children: [] },
    ],
  },
  {
    title: "프로젝트 관리",
    children: [
      { title: "프로젝트 생성/수정/삭제", children: [] },
      { title: "팀원 초대 및 권한 관리", children: [] },
    ],
  },
  {
    title: "GitHub 연동",
    children: [
      { title: "Repository 연결", children: [] },
      { title: "Issue/PR 조회", children: [] },
    ],
  },
  {
    title: "Dashboard",
    children: [
      { title: "진행률 차트", children: [] },
      { title: "팀원별 현황 카드", children: [] },
    ],
  },
];
