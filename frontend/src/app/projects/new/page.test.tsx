import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import NewProjectPage from "@/app/projects/new/page";
import type { Repository } from "@/lib/domains/github";
import type { Project } from "@/lib/domains/project";
import { githubApi } from "@/lib/services/github";
import { projectApi } from "@/lib/services/project";

/**
 * 새 프로젝트 만들기 마법사(12회차, Issue #17).
 * 1 GitHub 연결 → 2 프로젝트 설명(AI 추천·기획안 md) → 3 초기 설정 흐름과 진행선 표시를 확인한다.
 */

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const repo: Repository = {
  githubId: "1",
  name: "git-vide",
  fullName: "team/git-vide",
  private: false,
  htmlUrl: "https://github.com/team/git-vide",
  owner: { githubId: "9", githubLogin: "team", profileUrl: null } as Repository["owner"],
  permissions: { admin: true, push: true, pull: true },
};

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: "p1",
    ownerId: "u1",
    name: "git-vide",
    description: null,
    visibility: "PRIVATE",
    repositoryFullName: null,
    createdAt: "2026-11-23T00:00:00.000Z",
    updatedAt: "2026-11-23T00:00:00.000Z",
    myRole: "OWNER",
    memberCount: 1,
    dueDate: null,
    discordWebhookConfigured: false,
    lastSyncedAt: null,
    ...overrides,
  };
}

function currentStep() {
  return within(screen.getByRole("list", { name: "진행 단계" }))
    .getAllByRole("listitem")
    .findIndex((item) => item.getAttribute("aria-current") === "step");
}

beforeEach(() => {
  vi.spyOn(githubApi, "listMyRepos").mockResolvedValue([repo]);
  vi.spyOn(projectApi, "get").mockImplementation(async (id) => makeProject({ id }));
});

afterEach(() => {
  vi.restoreAllMocks();
  push.mockReset();
});

describe("1단계 · GitHub 연결", () => {
  it("진행선에 세 단계를 보여 주고 첫 단계가 현재 단계다", async () => {
    render(<NewProjectPage />);

    expect(screen.getByText("GitHub 연결")).toBeInTheDocument();
    expect(screen.getByText("프로젝트 설명")).toBeInTheDocument();
    expect(screen.getByText("초기 설정")).toBeInTheDocument();
    expect(currentStep()).toBe(0);
    expect(await screen.findByRole("radio", { name: /team\/git-vide/ })).toBeInTheDocument();
  });

  it("레포를 고르면 레포 이름으로 프로젝트를 만들고 연결한 뒤, 2단계에서 AI 추천을 채운다", async () => {
    const user = userEvent.setup();
    const create = vi.spyOn(projectApi, "create").mockResolvedValue(makeProject());
    const connect = vi.spyOn(githubApi, "connectRepository").mockResolvedValue({
      projectId: "p1",
      repositoryFullName: "team/git-vide",
      repository: repo,
    });
    const draft = vi.spyOn(projectApi, "createDescriptionDraft").mockResolvedValue({
      repositoryFullName: "team/git-vide",
      name: "GitVide",
      description: "AI로 Task를 나누는 대시보드",
      readme: { path: "README.md", htmlUrl: null, truncated: false },
      documents: [],
      skippedDocuments: [],
    });
    render(<NewProjectPage />);

    await user.click(await screen.findByRole("radio", { name: /team\/git-vide/ }));
    await user.click(screen.getByRole("button", { name: "이 레포로 시작하기" }));

    expect(create).toHaveBeenCalledWith({ name: "git-vide", description: "" });
    expect(connect).toHaveBeenCalledWith("p1", "team/git-vide");
    await waitFor(() => expect(currentStep()).toBe(1));
    expect(draft).toHaveBeenCalledTimes(1);
    expect(draft).toHaveBeenCalledWith("p1", []);
    expect(await screen.findByDisplayValue("GitVide")).toBeInTheDocument();
    expect(screen.getByDisplayValue("AI로 Task를 나누는 대시보드")).toBeInTheDocument();
    expect(screen.getByText(/읽은 자료: README\.md/)).toBeInTheDocument();
  });

  it("레포 연결만 실패하면 다시 눌러도 프로젝트를 또 만들지 않는다", async () => {
    const user = userEvent.setup();
    const create = vi.spyOn(projectApi, "create").mockResolvedValue(makeProject());
    const connect = vi
      .spyOn(githubApi, "connectRepository")
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({ projectId: "p1", repositoryFullName: "team/git-vide", repository: repo });
    vi.spyOn(projectApi, "createDescriptionDraft").mockRejectedValue(new TypeError("Failed to fetch"));
    render(<NewProjectPage />);

    await user.click(await screen.findByRole("radio", { name: /team\/git-vide/ }));
    await user.click(screen.getByRole("button", { name: "이 레포로 시작하기" }));
    await waitFor(() => expect(connect).toHaveBeenCalledTimes(1));
    expect(currentStep()).toBe(0);

    await user.click(screen.getByRole("button", { name: "이 레포로 시작하기" }));
    await waitFor(() => expect(currentStep()).toBe(1));
    expect(create).toHaveBeenCalledTimes(1);
    expect(connect).toHaveBeenCalledTimes(2);
  });
});

describe("1단계 · 레포가 없을 때", () => {
  it("레포 없이 시작하는 버튼은 없고, 레포가 없으면 GitHub에서 만들고 새로고침하도록 안내한다", async () => {
    const user = userEvent.setup();
    const list = vi.spyOn(githubApi, "listMyRepos").mockResolvedValueOnce([]).mockResolvedValueOnce([repo]);
    render(<NewProjectPage />);

    expect(await screen.findByText("연결할 수 있는 레포가 없어요.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "레포 없이 시작하기" })).not.toBeInTheDocument();
    expect(screen.getByText("GitHub에서 새 레포 만들기").closest("a")).toHaveAttribute("href", "https://github.com/new");

    await user.click(screen.getByRole("button", { name: "목록 새로고침" }));
    expect(await screen.findByRole("radio", { name: /team\/git-vide/ })).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(2);
  });
});

/** 레포를 골라 2단계로 넘어간다. AI 추천은 README 없는 새 레포처럼 실패시킨다(직접 입력 흐름 확인용) */
async function startWithEmptyRepository(user: ReturnType<typeof userEvent.setup>) {
  vi.spyOn(projectApi, "create").mockResolvedValue(makeProject());
  vi.spyOn(githubApi, "connectRepository").mockResolvedValue({
    projectId: "p1",
    repositoryFullName: "team/git-vide",
    repository: repo,
  });
  vi.spyOn(projectApi, "createDescriptionDraft").mockRejectedValue(new TypeError("Failed to fetch"));
  render(<NewProjectPage />);
  await user.click(await screen.findByRole("radio", { name: /team\/git-vide/ }));
  await user.click(screen.getByRole("button", { name: "이 레포로 시작하기" }));
  await waitFor(() => expect(currentStep()).toBe(1));
  await screen.findByText(/추천을 받지 못했어요|요청에 실패|네트워크/);
}

describe("2단계 · 프로젝트 설명 (추천이 안 될 때 직접 채우기)", () => {
  it("기획안 md로 설명을 채우고, 고친 제목·설명을 저장한 뒤 그 설명으로 Task를 만든다", async () => {
    const user = userEvent.setup();
    await startWithEmptyRepository(user);
    const update = vi
      .spyOn(projectApi, "update")
      .mockImplementation(async (id, patch) => ({ ...makeProject({ id }), ...patch, repositoryFullName: "team/git-vide" }));
    const generate = vi.spyOn(projectApi, "generateTasks").mockResolvedValue({
      tasks: [{ title: "로그인", children: [] }],
    });

    const nameInput = screen.getByLabelText("프로젝트 이름");
    await user.clear(nameInput);
    const file = new File(["# 스터디 플래너\n\n- 일정 공유\n- 출석 체크"], "plan.md", { type: "text/markdown" });
    await user.upload(screen.getByLabelText("기획안 파일"), file);

    expect(await screen.findByDisplayValue("스터디 플래너")).toBeInTheDocument();
    expect((screen.getByLabelText("프로젝트 설명") as HTMLTextAreaElement).value).toContain("출석 체크");
    expect(screen.getByText("plan.md 내용을 설명에 넣었어요.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "설명으로 AI Task 만들기" }));

    const description = "# 스터디 플래너\n\n- 일정 공유\n- 출석 체크";
    expect(update).toHaveBeenCalledWith("p1", { name: "스터디 플래너", description });
    expect(generate).toHaveBeenCalledWith("p1", description);
    expect(await screen.findByText("Task 1개가 저장되었어요")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "다음: 초기 설정" }));
    expect(currentStep()).toBe(2);
  });

  it("5,000자를 넘는 기획안은 앞부분만 넣고 알려 준다", async () => {
    const user = userEvent.setup();
    await startWithEmptyRepository(user);

    await user.upload(screen.getByLabelText("기획안 파일"), new File(["가".repeat(6000)], "long.md"));

    await waitFor(() =>
      expect((screen.getByLabelText("프로젝트 설명") as HTMLTextAreaElement).value).toHaveLength(5000)
    );
    expect(screen.getByText(/앞부분만 넣었어요/)).toBeInTheDocument();
  });

  it("README·Issue로 Task 만들기를 누르면 저장 후 확인 화면으로 보낸다", async () => {
    const user = userEvent.setup();
    await startWithEmptyRepository(user);

    await user.click(screen.getByRole("button", { name: "README·Issue로 Task 만들기" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/projects/p1/tasks/from-repository"));
  });
});

describe("3단계 · 초기 설정", () => {
  it("Task 없이 넘어가면 마감일·팀원 초대·Discord 카드와 완료 버튼을 보여 준다", async () => {
    const user = userEvent.setup();
    await startWithEmptyRepository(user);

    await user.click(screen.getByRole("button", { name: "Task 없이 다음" }));

    await waitFor(() => expect(currentStep()).toBe(2));
    expect(await screen.findByLabelText("마감일")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "팀원 초대" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Discord 일일 요약" })).toBeInTheDocument();
    // Button에 Link를 render하면 역할은 button으로 남으므로 글자에서 링크를 찾는다
    expect(screen.getByText("완료하고 Dashboard로").closest("a")).toHaveAttribute("href", "/projects/p1/dashboard");
  });

  it("팀원 초대는 GitHub 아이디의 @를 떼고 역할과 함께 보낸다", async () => {
    const user = userEvent.setup();
    await startWithEmptyRepository(user);
    const addMember = vi.spyOn(projectApi, "addMember").mockResolvedValue({
      id: "m9",
      role: "ADMIN",
      createdAt: "2026-11-23T00:00:00.000Z",
      user: { id: "u9", githubId: "9", githubLogin: "octocat", name: "Octo", profileUrl: null },
    });
    await user.click(screen.getByRole("button", { name: "Task 없이 다음" }));

    await user.type(await screen.findByLabelText("GitHub 아이디"), "@octocat");
    await user.click(screen.getByRole("button", { name: "관리자" }));
    await user.click(screen.getByRole("button", { name: "초대하기" }));

    expect(addMember).toHaveBeenCalledWith("p1", { githubLogin: "octocat", role: "ADMIN" });
    const invited = await screen.findByRole("list", { name: "초대한 팀원" });
    expect(within(invited).getByText("Octo")).toBeInTheDocument();
  });
});
