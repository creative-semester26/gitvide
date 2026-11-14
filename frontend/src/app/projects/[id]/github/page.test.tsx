import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import GithubConnectPage from "@/app/projects/[id]/github/page";
import { githubApi } from "@/lib/services/github";
import { projectApi } from "@/lib/services/project";
import type { Project } from "@/lib/domains/project";
import type { Repository } from "@/lib/domains/github";

/** GitHub 연동 화면 점검(11회차 D): 조회 실패 안내, 검색칸 이름. */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

// 레포 분해 진입 카드는 상수로 켜고 끈다. 테스트마다 바꿀 수 있게 getter로 대체하되,
// 기본값은 실제 모듈 값을 따른다(확인 화면이 생겨 켜 둔 상태인지 확인하려고).
const flags = vi.hoisted(() => ({ enabled: undefined as boolean | undefined, actual: false }));
vi.mock("@/lib/feature-flags", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/feature-flags")>();
  flags.actual = actual.FEATURE_REPOSITORY_TASK_DRAFT;
  return {
    ...actual,
    get FEATURE_REPOSITORY_TASK_DRAFT() {
      return flags.enabled ?? flags.actual;
    },
  };
});

const project: Project = {
  id: "1",
  ownerId: "u1",
  name: "GitVide",
  description: null,
  visibility: "PRIVATE",
  repositoryFullName: null,
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-01T00:00:00.000Z",
  myRole: "OWNER",
  memberCount: 1,
  taskCount: 0,
};

const repo: Repository = {
  githubId: "1",
  name: "front",
  fullName: "o/front",
  private: false,
  htmlUrl: "https://github.com/o/front",
  owner: { githubId: "9", githubLogin: "o", profileUrl: null },
  permissions: { admin: true, push: true, pull: true },
};

function renderPage() {
  const params = Object.assign(Promise.resolve({ id: "1" }), {
    status: "fulfilled",
    value: { id: "1" },
  });
  return render(<GithubConnectPage params={params} searchParams={Promise.resolve({})} />);
}

afterEach(() => {
  vi.restoreAllMocks();
  flags.enabled = undefined;
});

describe("GitHub 연동 화면 점검", () => {
  it("저장소 목록 조회가 실패하면 빈 목록 대신 실패 안내와 다시 시도를 보여 준다", async () => {
    vi.spyOn(projectApi, "get").mockResolvedValue(project);
    const listRepos = vi
      .spyOn(githubApi, "listRepos")
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce([repo]);
    renderPage();

    expect(await screen.findByText("Repository 목록을 불러오지 못했어요")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /다시 시도/ }));

    expect(await screen.findByText("o/front")).toBeInTheDocument();
    expect(listRepos).toHaveBeenCalledTimes(2);
  });

  it("저장소 검색칸은 placeholder가 아닌 이름을 가진다", async () => {
    vi.spyOn(projectApi, "get").mockResolvedValue(project);
    vi.spyOn(githubApi, "listRepos").mockResolvedValue([repo]);
    renderPage();
    expect(await screen.findByRole("searchbox", { name: "Repository 검색" })).toBeInTheDocument();
  });
});

describe('"이 레포로 Task Tree 만들기" 진입 카드 (11회차 D)', () => {
  function mockProject(overrides: Partial<Project>) {
    vi.spyOn(projectApi, "get").mockResolvedValue({ ...project, ...overrides });
    vi.spyOn(githubApi, "listRepos").mockResolvedValue([repo]);
  }

  it("확인 화면이 생겨 기본으로 켜져 있다", async () => {
    mockProject({ repositoryFullName: "o/front", taskCount: 0 });
    renderPage();
    expect(
      await screen.findByRole("link", { name: /이 레포로 Task Tree 만들기/ })
    ).toHaveAttribute("href", "/projects/1/tasks/from-repository");
  });

  it("기능을 끄면 보이지 않는다", async () => {
    flags.enabled = false;
    mockProject({ repositoryFullName: "o/front", taskCount: 0 });
    renderPage();
    await screen.findByRole("searchbox", { name: "Repository 검색" });
    expect(screen.queryByRole("link", { name: /이 레포로 Task Tree 만들기/ })).toBeNull();
  });

  it("기능을 켜면 저장소가 연결되고 Task가 0개일 때 확인 화면으로 가는 링크를 보여 준다", async () => {
    flags.enabled = true;
    mockProject({ repositoryFullName: "o/front", taskCount: 0 });
    renderPage();
    const link = await screen.findByRole("link", { name: /이 레포로 Task Tree 만들기/ });
    expect(link).toHaveAttribute("href", "/projects/1/tasks/from-repository");
  });

  it("Task가 이미 있으면 보이지 않는다(서버가 TASK_TREE_NOT_EMPTY로 거절)", async () => {
    flags.enabled = true;
    mockProject({ repositoryFullName: "o/front", taskCount: 3 });
    renderPage();
    await screen.findByRole("searchbox", { name: "Repository 검색" });
    expect(screen.queryByRole("link", { name: /이 레포로 Task Tree 만들기/ })).toBeNull();
  });

  it("저장소가 연결되지 않았으면 보이지 않는다", async () => {
    flags.enabled = true;
    mockProject({ repositoryFullName: null, taskCount: 0 });
    renderPage();
    await screen.findByRole("searchbox", { name: "Repository 검색" });
    expect(screen.queryByRole("link", { name: /이 레포로 Task Tree 만들기/ })).toBeNull();
  });
});
