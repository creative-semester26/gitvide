import { http } from "msw";
import { db } from "@/mocks/db";
import { ok, fail } from "@/mocks/response";
import type { TaskStatus } from "@/lib/domains/task";

/**
 * 시연용 목업 AI 분해 결과. 실제 LLM 연동 전까지 고정된 응답을 준다.
 * 원본은 팀원 B 담당 API(`POST /api/projects/:id/tasks/decompose`)로 대체될 예정.
 */
const mockDecomposeResult: Array<{ title: string; assignee: string; status: TaskStatus }> = [
  { title: "회원가입 / GitHub OAuth 로그인", assignee: "김도현", status: "미시작" },
  { title: "프로젝트 생성 및 관리 API", assignee: "김도현", status: "미시작" },
  { title: "GitHub Repository 연동", assignee: "이서연", status: "미시작" },
  { title: "AI 기능 자동 분해 모듈", assignee: "이서연", status: "미시작" },
  { title: "Task Tree UI 구현", assignee: "박지민", status: "미시작" },
  { title: "Dashboard 시각화", assignee: "박지민", status: "미시작" },
];

export const handlers = [
  // --- Projects ---
  http.get("/api/projects", () => {
    return ok(db.projects.list());
  }),

  http.post("/api/projects", async ({ request }) => {
    const body = (await request.json()) as { name?: string; description?: string };
    if (!body.name?.trim()) return fail("프로젝트 이름을 입력해주세요");
    const project = db.projects.create({
      name: body.name.trim(),
      description: body.description?.trim() ?? "",
    });
    return ok(project, "프로젝트를 생성했어요");
  }),

  http.get("/api/projects/:id", ({ params }) => {
    const project = db.projects.get(params.id as string);
    if (!project) return fail("프로젝트를 찾을 수 없어요", 404);
    return ok(project);
  }),

  // --- Tasks ---
  http.get("/api/projects/:id/tasks", ({ params }) => {
    return ok(db.tasks.listFlat(params.id as string));
  }),

  http.post("/api/projects/:id/tasks", async ({ params, request }) => {
    const projectId = params.id as string;
    const body = (await request.json()) as {
      title?: string;
      assignee?: string;
      status?: TaskStatus;
      parentId?: string | null;
      linkedIssue?: string;
    };
    if (!body.title?.trim()) return fail("Task 제목을 입력해주세요");
    const task = db.tasks.create(projectId, {
      title: body.title.trim(),
      assignee: body.assignee ?? "",
      status: body.status,
      parentId: body.parentId ?? null,
      linkedIssue: body.linkedIssue,
    });
    return ok(task, "Task를 추가했어요");
  }),

  http.patch("/api/projects/:id/tasks/:taskId", async ({ params, request }) => {
    const projectId = params.id as string;
    const taskId = params.taskId as string;
    const patch = (await request.json()) as Record<string, unknown>;
    const task = db.tasks.update(projectId, taskId, patch);
    if (!task) return fail("Task를 찾을 수 없어요", 404);
    return ok(task, "Task를 수정했어요");
  }),

  http.delete("/api/projects/:id/tasks/:taskId", ({ params }) => {
    const projectId = params.id as string;
    const taskId = params.taskId as string;
    db.tasks.remove(projectId, taskId);
    return ok(null, "Task를 삭제했어요");
  }),

  // AI 기능 분해: 설명 텍스트를 받아 Task 초안 목록을 만들어 준다(실제 저장은 하지 않음 —
  // 확인 다이얼로그에서 사용자가 선택/수정 후 별도로 POST .../tasks 로 저장한다).
  // 프로젝트 생성 전(신규 프로젝트 마법사)과 생성 후(Task Tree 화면) 양쪽에서 쓰이므로
  // 프로젝트에 종속되지 않는 공통 경로로 둔다.
  http.post("/api/tasks/decompose", async () => {
    return ok(
      mockDecomposeResult.map((task, i) => ({ ...task, id: `draft-${i}` }))
    );
  }),

  // --- Members ---
  // 현재 팀 구성은 프로젝트와 무관하게 고정 4인이므로 프로젝트 비종속 경로로도 제공한다.
  http.get("/api/members", () => {
    return ok(db.members.list());
  }),

  http.get("/api/projects/:id/members", () => {
    return ok(db.members.list());
  }),

  // --- GitHub ---
  http.get("/api/github/repositories", () => {
    return ok(db.github.listRepositories());
  }),

  http.get("/api/projects/:id/github/activity", ({ params }) => {
    return ok(db.github.listActivity(params.id as string));
  }),

  http.post("/api/projects/:id/github/sync", async () => {
    // 동기 응답 방식 mock. 실패 케이스는 아직 [확정 필요] 상태라 항상 성공으로 둔다.
    await new Promise((resolve) => setTimeout(resolve, 600));
    return ok(null, "GitHub 활동을 최신 상태로 동기화했어요");
  }),

  http.get("/api/projects/:id/github/issues", ({ params }) => {
    return ok(db.github.listIssues(params.id as string));
  }),

  http.patch("/api/projects/:id/github/issues/:issueId", async ({ params, request }) => {
    const projectId = params.id as string;
    const issueId = params.issueId as string;
    const body = (await request.json()) as { mappedTask?: string | null };
    const issue = db.github.mapIssueToTask(projectId, issueId, body.mappedTask ?? null);
    if (!issue) return fail("Issue를 찾을 수 없어요", 404);
    return ok(issue);
  }),
];
