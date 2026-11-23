import { http } from "msw";
import { db, MockApiError, validateDocumentPaths } from "@/mocks/db";
import { ok, fail } from "@/mocks/response";
import { isDiscordWebhookUrl } from "@/lib/discord-webhook";
import type { GithubItemState, GithubItemType } from "@/lib/domains/github";
import type { MemberRole } from "@/lib/domains/member";
import type { Project } from "@/lib/domains/project";
import type { GeneratedTaskNode, TaskStatus } from "@/lib/domains/task";

/**
 * 목 API 경로와 응답 형태는 팀원 A·B의 실제 백엔드 구현을 따른다(GitHub 연동은 6주차 기준).
 * 실제 API로 교체할 때 화면 코드를 고치지 않아도 되도록 여기서 미리 맞춰 둔다.
 *
 * 명세에 없어 프론트에서 추가로 요청할 엔드포인트는 [요청 예정] 주석으로 표시했다.
 * AI Task 생성은 4주차에 팀원 B 구현(즉시 저장)으로 확정되어 그 계약을 따른다.
 */

/** 서버(팀원 A)처럼 `YYYY-MM-DD`이면서 달력에 있는 날짜만 받는다(2026-02-30 거부). */
function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** 서버(팀원 B)와 같은 저장소 이름 형식 검사: owner/repository, 앞뒤 공백 제거. */
const REPOSITORY_FULL_NAME = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
/** 동기화 중인 프로젝트. 서버의 동시 동기화 차단(SYNC_IN_PROGRESS)을 흉내 낸다. */
const syncingProjects = new Set<string>();

/**
 * Issue/PR 목록의 state 쿼리 검사. 서버처럼 응답과 같은 대문자만 받고, 빈 값·중복 지정·
 * 허용되지 않은 값은 400 VALIDATION_ERROR다. 생략하면 전체(null).
 */
function parseStateFilter(
  url: URL,
  allowed: GithubItemState[]
): GithubItemState | null | Response {
  const values = url.searchParams.getAll("state");
  if (values.length === 0) return null;
  const [value] = values;
  if (values.length > 1 || !allowed.includes(value as GithubItemState)) {
    return fail("VALIDATION_ERROR", `state는 ${allowed.join(", ")} 중 하나여야 합니다.`);
  }
  return value as GithubItemState;
}

/** 저장소가 연결되지 않은 프로젝트의 Issue/PR 조회는 서버에서 404 NOT_FOUND다. */
function requireLinkedRepository(project: Project) {
  if (!project.repositoryFullName) {
    throw new MockApiError("NOT_FOUND", "프로젝트에 연결된 GitHub 저장소가 없습니다.", 404);
  }
}

/** db가 던진 서버 규칙 위반을 공통 실패 응답으로 바꾼다. */
function handle(run: () => Response): Response {
  try {
    return run();
  } catch (error) {
    if (error instanceof MockApiError) return fail(error.code, error.message, error.status);
    throw error;
  }
}

/**
 * 프로젝트 존재와 내 역할을 확인한다(서버 ProjectAccessService). 목업에서는 프로젝트마다
 * 정해 둔 myRole이 곧 내 역할이다. 역할이 모자라면 서버와 같은 코드로 거부한다.
 */
function requireRole(projectId: string, allowed?: MemberRole[]): Project {
  const project = db.projects.get(projectId);
  if (!project) throw new MockApiError("PROJECT_NOT_FOUND", "프로젝트를 찾을 수 없습니다.", 404);
  if (allowed && !allowed.includes(project.myRole)) {
    if (allowed.length === 1 && allowed[0] === "OWNER") {
      throw new MockApiError("PROJECT_OWNER_REQUIRED", "프로젝트 소유자만 할 수 있습니다.", 403);
    }
    throw new MockApiError("PROJECT_ACCESS_DENIED", "프로젝트 관리자 권한이 필요합니다.", 403);
  }
  return project;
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

  // GET /users/me (팀원 A). 목업 로그인 사용자와 같은 이름을 준다.
  http.get("*/api/users/me", () => {
    return ok({
      id: "u0",
      githubId: "1000",
      githubLogin: "testuser",
      name: "testuser",
      profileUrl: null as string | null,
      githubConnected: true,
      createdAt: "2026-09-28T00:00:00.000Z",
    });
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

  // 수정은 OWNER·ADMIN. 서버처럼 응답에 myRole·memberCount가 없다(화면이 기존 값에 덮어쓴다).
  http.patch("*/api/projects/:id", async ({ params, request }) => {
    const projectId = params.id as string;
    const body = (await request.json()) as {
      name?: string;
      description?: string;
      repositoryFullName?: string | null;
      dueDate?: string | null;
      discordWebhookUrl?: string | null;
    };
    return handle(() => {
      requireRole(projectId, ["OWNER", "ADMIN"]);
      if (body.name !== undefined && !body.name.trim()) {
        return fail("VALIDATION_ERROR", "프로젝트 이름을 입력해주세요");
      }
      // 마감일·웹훅(11회차, 팀원 A): null 또는 빈 문자열이면 해제. 검사를 모두 마친 뒤에 저장한다.
      const dueDate = body.dueDate === undefined ? undefined : body.dueDate?.trim() || null;
      if (dueDate && !isCalendarDate(dueDate)) {
        return fail("VALIDATION_ERROR", "마감일은 YYYY-MM-DD 형식의 실제 날짜여야 합니다.");
      }
      const webhook =
        body.discordWebhookUrl === undefined ? undefined : body.discordWebhookUrl?.trim() || null;
      if (webhook && !isDiscordWebhookUrl(webhook)) {
        return fail("VALIDATION_ERROR", "Discord 웹훅 주소 형식이 아닙니다.");
      }
      const patch: Partial<
        Pick<Project, "name" | "description" | "repositoryFullName" | "dueDate">
      > = {};
      if (dueDate !== undefined) patch.dueDate = dueDate;
      if (body.name !== undefined) patch.name = body.name.trim();
      if (body.description !== undefined) patch.description = body.description.trim();
      // 서버는 PATCH로 받은 저장소 이름을 형식만 검사한다. 연결은 PUT .../github/repository를,
      // PATCH는 연결 해제(null)에만 쓴다(docs/api/api-github.md "알려진 한계").
      if (body.repositoryFullName !== undefined) {
        const name = body.repositoryFullName?.trim() ?? null;
        if (name !== null && !REPOSITORY_FULL_NAME.test(name)) {
          return fail("VALIDATION_ERROR", "저장소는 owner/repository 형식이어야 합니다.");
        }
        patch.repositoryFullName = name;
      }
      if (webhook !== undefined) db.projects.setDiscordWebhook(projectId, webhook);
      const project = db.projects.update(projectId, patch)!;
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { myRole, memberCount, taskCount, progress, ...fields } = project;
      return ok(fields, "프로젝트를 수정했어요");
    });
  }),

  // Discord 일일 요약 지금 보내기(설정 화면 테스트 전송, 11회차 팀원 A). OWNER·ADMIN.
  http.post("*/api/projects/:id/discord-summaries", ({ params }) => {
    const projectId = params.id as string;
    return handle(() => {
      const project = requireRole(projectId, ["OWNER", "ADMIN"]);
      if (!db.projects.hasDiscordWebhook(projectId)) {
        return fail("DISCORD_WEBHOOK_NOT_CONFIGURED", "Discord 웹훅이 설정되지 않았습니다.");
      }
      const due = project.dueDate ? ` · 마감 ${project.dueDate}` : "";
      return ok(
        {
          sentAt: new Date().toISOString(),
          content: `📊 **${project.name}** 일일 요약\n\n진행률 **${project.progress ?? 0}%**${due}`,
        },
        "Discord로 요약을 보냈어요"
      );
    });
  }),

  // 삭제는 OWNER만.
  http.delete("*/api/projects/:id", ({ params }) => {
    const projectId = params.id as string;
    return handle(() => {
      requireRole(projectId, ["OWNER"]);
      db.projects.remove(projectId);
      return ok({ id: projectId }, "프로젝트를 삭제했어요");
    });
  }),

  // 진행률 조회 (팀원 B 8주차 구현). Dashboard는 프론트 계산 대신 이 값을 사용한다.
  http.get("*/api/projects/:id/progress", ({ params }) => {
    const projectId = params.id as string;
    if (!db.projects.get(projectId)) {
      return fail("PROJECT_NOT_FOUND", "프로젝트를 찾을 수 없어요", 404);
    }
    return ok(db.projects.progress(projectId));
  }),

  // 정체 Task (11회차 팀원 C, docs/api/api-github.md "정체 Task"). 판정은 Discord 요약과 같은 서버 함수다.
  http.get("*/api/projects/:id/stalled-tasks", ({ params }) => {
    const projectId = params.id as string;
    return handle(() => {
      requireRole(projectId);
      return ok(db.projects.stalledTasks(projectId));
    });
  }),

  // --- Tasks (팀원 A docs/api/api-tasks.md, 5주차) ---
  // 규칙(전이 표·하위 완료·깊이·순환·상위 자동 반영)은 db.tasks가 서버와 같게 검사한다.
  http.get("*/api/projects/:id/tasks", ({ params }) => {
    const projectId = params.id as string;
    return handle(() => {
      requireRole(projectId);
      return ok(db.tasks.tree(projectId));
    });
  }),

  http.post("*/api/projects/:id/tasks", async ({ params, request }) => {
    const projectId = params.id as string;
    const body = (await request.json()) as {
      title?: string;
      parentId?: string | null;
      assigneeId?: string | null;
    };
    return handle(() => {
      requireRole(projectId);
      const task = db.tasks.create(projectId, {
        title: body.title ?? "",
        parentId: body.parentId,
        assigneeId: body.assigneeId,
      });
      return ok(task, "Task를 추가했어요");
    });
  }),

  http.get("*/api/projects/:id/tasks/:taskId", ({ params }) => {
    const projectId = params.id as string;
    const taskId = params.taskId as string;
    return handle(() => {
      requireRole(projectId);
      const task = db.tasks.get(projectId, taskId);
      if (!task) return fail("TASK_NOT_FOUND", "Task를 찾을 수 없습니다.", 404);
      return ok(task);
    });
  }),

  http.patch("*/api/projects/:id/tasks/:taskId", async ({ params, request }) => {
    const projectId = params.id as string;
    const taskId = params.taskId as string;
    const patch = (await request.json()) as {
      title?: string;
      parentId?: string | null;
      assigneeId?: string | null;
    };
    return handle(() => {
      requireRole(projectId);
      return ok(db.tasks.update(projectId, taskId, patch), "Task를 수정했어요");
    });
  }),

  http.patch("*/api/projects/:id/tasks/:taskId/status", async ({ params, request }) => {
    const projectId = params.id as string;
    const taskId = params.taskId as string;
    const body = (await request.json()) as { status?: TaskStatus };
    return handle(() => {
      requireRole(projectId);
      return ok(db.tasks.updateStatus(projectId, taskId, body.status as TaskStatus));
    });
  }),

  // 삭제는 OWNER·ADMIN만(MEMBER는 403 PROJECT_ACCESS_DENIED).
  http.delete("*/api/projects/:id/tasks/:taskId", ({ params }) => {
    const projectId = params.id as string;
    const taskId = params.taskId as string;
    return handle(() => {
      requireRole(projectId, ["OWNER", "ADMIN"]);
      const deletedCount = db.tasks.remove(projectId, taskId);
      return ok({ id: taskId, deletedCount }, "Task를 삭제했어요");
    });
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
      const task = db.tasks.create(projectId, { title: node.title, parentId });
      node.children.forEach((child) => save(child, task.id));
    };
    mockGeneratedTasks.forEach((node) => save(node, null));
    return ok({ tasks: mockGeneratedTasks });
  }),

  // --- 저장소 기반 Task Tree 초안 (팀원 B 10주차, 협의 전 초안 — docs/api/api-github.md) ---
  // 초안은 저장하지 않으므로 200. 프로젝트 멤버면 누구나.
  http.get("*/api/projects/:id/repository-task-drafts/documents", ({ params }) => {
    const projectId = params.id as string;
    return handle(() => {
      requireRole(projectId);
      return ok(db.github.repositoryDocuments(projectId));
    });
  }),

  http.post("*/api/projects/:id/repository-task-drafts", async ({ params, request }) => {
    const projectId = params.id as string;
    // 본문은 없어도 된다(문서를 고르지 않은 요청). 배열 본문 등은 서버처럼 documentPaths 없음으로 본다.
    const text = await request.text();
    return handle(() => {
      let parsed: unknown = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        throw new MockApiError("VALIDATION_ERROR", "요청 본문이 올바른 JSON이 아닙니다.");
      }
      const documentPaths =
        parsed && typeof parsed === "object" && !Array.isArray(parsed)
          ? (parsed as { documentPaths?: unknown }).documentPaths
          : undefined;
      // 서버처럼 형식 검사가 권한 확인보다 먼저다.
      validateDocumentPaths(documentPaths);
      requireRole(projectId);
      return ok(db.github.repositoryTaskDraft(projectId, documentPaths));
    });
  }),

  http.post("*/api/projects/:id/repository-task-drafts/apply", async ({ params, request }) => {
    const projectId = params.id as string;
    const body = (await request.json()) as { repositoryFullName?: unknown; tasks?: unknown };
    return handle(() => {
      requireRole(projectId);
      const result = db.github.applyRepositoryTaskDraft(projectId, body);
      return ok(result, "Task Tree를 저장했어요", 201);
    });
  }),

  // --- Members (팀원 A) ---
  // 역할·공개 프로필만 준다. 담당 건수·완료율은 화면이 Task에서 산출한다(5주차 확정).
  http.get("*/api/projects/:id/members", ({ params }) => {
    const projectId = params.id as string;
    return handle(() => {
      requireRole(projectId);
      return ok(db.members.list(projectId));
    });
  }),

  // 팀원 초대(OWNER·ADMIN). role 생략은 MEMBER, OWNER는 지정할 수 없고 ADMIN은 소유자만 지정한다.
  http.post("*/api/projects/:id/members", async ({ params, request }) => {
    const projectId = params.id as string;
    const body = (await request.json()) as { githubLogin?: unknown; role?: unknown };
    return handle(() => {
      const project = requireRole(projectId, ["OWNER", "ADMIN"]);
      const githubLogin = typeof body.githubLogin === "string" ? body.githubLogin.trim() : "";
      if (!githubLogin || githubLogin.length > 39) {
        return fail("VALIDATION_ERROR", "GitHub 로그인 아이디를 입력해 주세요.");
      }
      const role = body.role ?? "MEMBER";
      if (role !== "MEMBER" && role !== "ADMIN") {
        return fail("INVALID_MEMBER_ROLE", "멤버 역할은 ADMIN 또는 MEMBER만 지정할 수 있습니다.");
      }
      if (role === "ADMIN" && project.myRole !== "OWNER") {
        return fail("PROJECT_OWNER_REQUIRED", "프로젝트 소유자만 할 수 있습니다.", 403);
      }
      return ok(db.members.add(projectId, githubLogin, role), "요청 성공", 201);
    });
  }),

  // --- 프로젝트 제목·설명 초안 (12회차 팀원 A, docs/api/api-projects.md) ---
  // 저장하지 않으므로 200. 문서 경로 형식 검사가 권한 확인보다 먼저다(Task Tree 초안과 같음).
  http.post("*/api/projects/:id/description-drafts", async ({ params, request }) => {
    const projectId = params.id as string;
    const text = await request.text();
    return handle(() => {
      let parsed: unknown = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        throw new MockApiError("VALIDATION_ERROR", "요청 본문이 올바른 JSON이 아닙니다.");
      }
      const documentPaths =
        parsed && typeof parsed === "object" && !Array.isArray(parsed)
          ? (parsed as { documentPaths?: unknown }).documentPaths
          : undefined;
      validateDocumentPaths(documentPaths);
      requireRole(projectId);
      return ok(db.github.descriptionDraft(projectId, documentPaths));
    });
  }),

  // --- GitHub (팀원 B 6주차 구현, docs/api/api-github.md) ---
  // 프로젝트 없이 내 저장소 목록(12회차 팀원 A). 새 프로젝트 만들기 1단계용, 프로젝트 권한을 보지 않는다.
  http.get("*/api/github/repos", () => {
    return ok(db.github.listRepositories());
  }),

  // 연결할 수 있는 저장소 목록. 프로젝트 OWNER·ADMIN만.
  http.get("*/api/projects/:id/github/repos", ({ params }) => {
    return handle(() => {
      requireRole(params.id as string, ["OWNER", "ADMIN"]);
      return ok(db.github.listRepositories());
    });
  }),

  // 저장소 연결(교체 포함). 존재·읽기 권한을 확인하고 GitHub 정식 이름으로 저장한다.
  http.put("*/api/projects/:id/github/repository", async ({ params, request }) => {
    const projectId = params.id as string;
    const body = (await request.json()) as { repositoryFullName?: unknown };
    return handle(() => {
      requireRole(projectId, ["OWNER", "ADMIN"]);
      const name =
        typeof body.repositoryFullName === "string" ? body.repositoryFullName.trim() : "";
      if (!REPOSITORY_FULL_NAME.test(name)) {
        return fail("VALIDATION_ERROR", "저장소는 owner/repository 형식이어야 합니다.");
      }
      const repo = db.github.findRepository(name);
      if (!repo) {
        return fail(
          "GITHUB_REPOSITORY_NOT_ACCESSIBLE",
          "저장소를 찾을 수 없거나 접근 권한이 없습니다.",
          404
        );
      }
      if (!repo.permissions.pull) {
        return fail("GITHUB_REPOSITORY_NOT_ACCESSIBLE", "저장소 읽기 권한이 없습니다.", 403);
      }
      return ok(db.github.connectRepository(projectId, repo), "요청 성공");
    });
  }),

  // Issue 목록 (PR 제외). state: OPEN | CLOSED, 생략하면 전체.
  http.get("*/api/projects/:id/github/issues", ({ params, request }) => {
    const projectId = params.id as string;
    return handle(() => {
      requireLinkedRepository(requireRole(projectId));
      const state = parseStateFilter(new URL(request.url), ["OPEN", "CLOSED"]);
      if (state instanceof Response) return state;
      const items = db.github.listIssues(projectId);
      return ok(state ? items.filter((item) => item.state === state) : items);
    });
  }),

  // PR 목록. state: OPEN | CLOSED | MERGED, 생략하면 전체.
  http.get("*/api/projects/:id/github/pulls", ({ params, request }) => {
    const projectId = params.id as string;
    return handle(() => {
      requireLinkedRepository(requireRole(projectId));
      const state = parseStateFilter(new URL(request.url), ["OPEN", "CLOSED", "MERGED"]);
      if (state instanceof Response) return state;
      const items = db.github.listPulls(projectId);
      return ok(state ? items.filter((item) => item.state === state) : items);
    });
  }),

  // 동기화 실행(팀원 A 9회차). 같은 프로젝트가 이미 동기화 중이면 서버처럼 409 SYNC_IN_PROGRESS.
  http.post("*/api/projects/:id/syncs", async ({ params }) => {
    const projectId = params.id as string;
    if (!db.projects.get(projectId)?.repositoryFullName) {
      return fail("NOT_FOUND", "프로젝트에 연결된 GitHub 저장소가 없습니다.", 404);
    }
    if (syncingProjects.has(projectId)) {
      return fail("SYNC_IN_PROGRESS", "이미 동기화가 진행 중입니다.", 409);
    }
    syncingProjects.add(projectId);
    try {
      // 실제 동기화는 GitHub 호출이 있어 즉시 끝나지 않는다. 버튼의 진행 중 상태를
      // 확인할 수 있도록 지연을 준다.
      await new Promise((resolve) => setTimeout(resolve, 600));
      return ok(db.github.sync(projectId), "GitHub 활동을 최신 상태로 동기화했어요");
    } finally {
      syncingProjects.delete(projectId);
    }
  }),

  // Task-Issue/PR 매핑 (팀원 B 8주차 구현, docs/api/api-github.md)
  // 매핑 등록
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
    // 서버처럼 itemType은 소문자만 받는다(Issue/PR 상태 값과 달리 대문자는 400).
    if (
      (itemType !== "issue" && itemType !== "pr") ||
      typeof number !== "number" ||
      !Number.isInteger(number) ||
      number <= 0
    ) {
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

  // Task에서 GitHub Issue 만들기(팀원 A 10회차, docs/api/api-github.md). 프로젝트 멤버면 누구나.
  http.get("*/api/tasks/:taskId/github-issues/draft", ({ params }) => {
    const taskId = params.taskId as string;
    const projectId = db.tasks.findProjectByTask(taskId);
    if (!projectId) return fail("TASK_NOT_FOUND", "Task를 찾을 수 없어요", 404);
    return handle(() => {
      requireRole(projectId);
      return ok(db.github.issueDraft(projectId, taskId));
    });
  }),

  // AI Issue 초안(팀원 B 11회차). 저장소가 연결돼 있어야 한다(README를 읽으므로).
  http.post("*/api/tasks/:taskId/github-issues/ai-draft", ({ params }) => {
    const taskId = params.taskId as string;
    const projectId = db.tasks.findProjectByTask(taskId);
    if (!projectId) return fail("TASK_NOT_FOUND", "Task를 찾을 수 없어요", 404);
    return handle(() => {
      requireLinkedRepository(requireRole(projectId));
      return ok(db.github.issueAiDraft(projectId, taskId));
    });
  }),

  http.post("*/api/tasks/:taskId/github-issues", async ({ params, request }) => {
    const taskId = params.taskId as string;
    const projectId = db.tasks.findProjectByTask(taskId);
    if (!projectId) return fail("TASK_NOT_FOUND", "Task를 찾을 수 없어요", 404);
    const body = (await request.json()) as { title?: unknown; body?: unknown };
    return handle(() => {
      requireLinkedRepository(requireRole(projectId));
      const draft = db.github.issueDraft(projectId, taskId);
      const title = body.title === undefined ? draft.title : body.title;
      const text = body.body === undefined ? draft.body : body.body;
      if (typeof title !== "string" || title.trim().length < 1 || title.length > 256) {
        return fail("VALIDATION_ERROR", "Issue 제목은 1~256자여야 합니다.");
      }
      if (typeof text !== "string" || text.length > 60000) {
        return fail("VALIDATION_ERROR", "Issue 본문은 60,000자 이하여야 합니다.");
      }
      return ok(
        db.github.createIssue(projectId, taskId, { title: title.trim(), body: text }),
        "Issue를 만들고 Task에 매핑했어요",
        201
      );
    });
  }),

  // 매핑 자동 추천(팀원 D 제안 계약, 서버 미구현: docs/handoff/2026-11-link-suggestions-proposal.md).
  http.get("*/api/projects/:id/link-suggestions", ({ params }) => {
    const projectId = params.id as string;
    return handle(() => {
      requireRole(projectId);
      return ok(db.github.listSuggestions(projectId));
    });
  }),

  http.post("*/api/projects/:id/link-suggestions/:sid/:action", ({ params }) => {
    const projectId = params.id as string;
    const action = params.action as string;
    if (action !== "accept" && action !== "dismiss") return fail("NOT_FOUND", "없는 경로입니다.", 404);
    return handle(() => {
      requireRole(projectId);
      const link = db.github.resolveSuggestion(projectId, params.sid as string, action);
      return action === "accept"
        ? ok(link, "추천한 PR을 Task에 연결했어요", 201)
        : ok(null, "추천을 무시했어요");
    });
  }),

  // 프로젝트 전체 매핑 조회. 삭제된 Task의 매핑(taskId: null)도 포함한다.
  http.get("*/api/projects/:id/github-links", ({ params }) => {
    return ok(db.github.listLinks(params.id as string));
  }),

  // 매핑 해제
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
