import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import GithubIssuesPage from "@/app/projects/[id]/github/issues/page";
import { githubApi } from "@/lib/services/github";
import { projectApi } from "@/lib/services/project";
import type { GithubItem, TaskGithubLink } from "@/lib/domains/github";
import type { Project } from "@/lib/domains/project";
import type { Task } from "@/lib/domains/task";

/**
 * Issue/PR 화면의 "Task로 Issue 만들기" 진입점(11회차 D).
 * Task를 고르면 CreateIssueDialog가 열리고, 만들면 목록을 다시 불러온다.
 */

function makeProject(repositoryFullName: string | null): Project {
  return {
    id: "1",
    ownerId: "u1",
    name: "GitVide",
    description: null,
    visibility: "PRIVATE",
    repositoryFullName,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    myRole: "OWNER",
    memberCount: 1,
  };
}

function makeTask(id: string, title: string): Task {
  return {
    id,
    projectId: "1",
    parentId: null,
    title,
    status: "NOT_STARTED",
    progressRate: 0,
    assignee: null,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    children: [],
  };
}

const issue: GithubItem = {
  number: 5,
  title: "로그인 버그",
  itemType: "issue",
  state: "OPEN",
  htmlUrl: "https://github.com/o/r/issues/5",
  assignees: [],
};

const link: TaskGithubLink = {
  id: "gl-1",
  projectId: "1",
  taskId: "t-login",
  itemType: "issue",
  githubItemNumber: 5,
  githubState: "OPEN",
  lastSyncedAt: null,
};

function renderPage() {
  const params = Object.assign(Promise.resolve({ id: "1" }), {
    status: "fulfilled",
    value: { id: "1" },
  });
  return render(<GithubIssuesPage params={params} searchParams={Promise.resolve({})} />);
}

function mockLoad(repositoryFullName: string | null) {
  vi.spyOn(projectApi, "get").mockResolvedValue(makeProject(repositoryFullName));
  vi.spyOn(projectApi, "tasks").mockResolvedValue([
    makeTask("t-login", "로그인 화면"),
    makeTask("t-chart", "진행률 차트"),
  ]);
  const listIssues = vi.spyOn(githubApi, "listIssues").mockResolvedValue([issue]);
  vi.spyOn(githubApi, "listPulls").mockResolvedValue([]);
  vi.spyOn(githubApi, "listProjectLinks").mockResolvedValue([link]);
  vi.spyOn(githubApi, "listLinkSuggestions").mockResolvedValue([]);
  return { listIssues };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Task로 Issue 만들기 진입점", () => {
  it("저장소가 연결되지 않았으면 버튼을 보여 주지 않는다", async () => {
    mockLoad(null);
    renderPage();
    await screen.findByText("연결된 Repository가 없어요");
    expect(screen.queryByRole("button", { name: "Task로 Issue 만들기" })).not.toBeInTheDocument();
  });

  it("Task 목록에 연결된 Issue/PR 수를 보여 주고, 고르면 Issue 대화 상자를 연다", async () => {
    mockLoad("o/r");
    const getDraft = vi
      .spyOn(githubApi, "getIssueDraft")
      .mockResolvedValue({ title: "로그인 화면", body: "Task: t-login" });
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "Task로 Issue 만들기" }));
    const picker = await screen.findByRole("dialog", { name: "어떤 Task로 만들까요?" });
    const loginOption = within(picker).getByRole("radio", { name: /로그인 화면/ });
    expect(loginOption).toHaveAccessibleName(/연결 1건/);
    expect(within(picker).getByRole("radio", { name: /진행률 차트/ })).not.toHaveAccessibleName(
      /연결/
    );

    await userEvent.click(loginOption);
    await userEvent.click(within(picker).getByRole("button", { name: "다음" }));

    expect(await screen.findByRole("dialog", { name: "GitHub Issue 만들기" })).toBeInTheDocument();
    expect(getDraft).toHaveBeenCalledWith("t-login");
  });

  it("Task를 고르기 전에는 다음으로 갈 수 없다", async () => {
    mockLoad("o/r");
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Task로 Issue 만들기" }));
    const picker = await screen.findByRole("dialog", { name: "어떤 Task로 만들까요?" });
    expect(within(picker).getByRole("button", { name: "다음" })).toBeDisabled();
  });

  it("Issue를 만들면 목록과 매핑을 다시 불러온다", async () => {
    const { listIssues } = mockLoad("o/r");
    vi.spyOn(githubApi, "getIssueDraft").mockResolvedValue({
      title: "진행률 차트",
      body: "Task: t-chart",
    });
    vi.spyOn(githubApi, "createIssueFromTask").mockResolvedValue({
      issue: { ...issue, number: 6, title: "진행률 차트" },
      link: { ...link, id: "gl-2", taskId: "t-chart", githubItemNumber: 6 },
    });
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "Task로 Issue 만들기" }));
    const picker = await screen.findByRole("dialog", { name: "어떤 Task로 만들까요?" });
    await userEvent.click(within(picker).getByRole("radio", { name: /진행률 차트/ }));
    await userEvent.click(within(picker).getByRole("button", { name: "다음" }));
    await userEvent.click(await screen.findByRole("button", { name: "GitHub에 Issue 만들기" }));

    await screen.findByText("#6 Issue를 만들었어요");
    await waitFor(() => expect(listIssues).toHaveBeenCalledTimes(2));
  });
});

describe("Issue/PR 화면 점검(11회차 D)", () => {
  it("목록 조회가 실패하면 '없어요' 대신 실패 안내와 다시 시도를 보여 준다", async () => {
    mockLoad("o/r");
    const listIssues = vi
      .spyOn(githubApi, "listIssues")
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue([issue]);
    renderPage();

    expect(await screen.findByText("Issue/PR 목록을 불러오지 못했어요")).toBeInTheDocument();
    expect(screen.queryByText("아직 Issue나 PR이 없어요")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /다시 시도/ }));
    expect(await screen.findByText("로그인 버그")).toBeInTheDocument();
    expect(listIssues).toHaveBeenCalledTimes(2);
  });

  it("카드마다 매핑 선택 상자의 이름에 Issue/PR 번호와 제목이 들어간다", async () => {
    mockLoad("o/r");
    renderPage();
    expect(
      await screen.findByRole("combobox", { name: "#5 로그인 버그에 연결할 Task" })
    ).toBeInTheDocument();
  });
});

describe("Task 매핑 해제(12회차 통합 검증에서 발견)", () => {
  const unmapped: GithubItem = {
    number: 9,
    title: "차트 색 버그",
    itemType: "pr",
    state: "OPEN",
    htmlUrl: "https://github.com/o/r/pull/9",
    assignees: [],
  };

  function mockWithUnmapped() {
    const loaded = mockLoad("o/r");
    vi.spyOn(githubApi, "listPulls").mockResolvedValue([unmapped]);
    return loaded;
  }

  function card(name: RegExp) {
    return screen.getByText(name).closest("[data-slot='card']") as HTMLElement;
  }

  it("연결된 항목의 선택지에만 '연결 해제'가 있다", async () => {
    mockWithUnmapped();
    renderPage();

    await userEvent.click(await screen.findByRole("combobox", { name: "#9 차트 색 버그에 연결할 Task" }));
    expect(await screen.findByRole("option", { name: "로그인 화면" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "연결 해제" })).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");

    await userEvent.click(screen.getByRole("combobox", { name: "#5 로그인 버그에 연결할 Task" }));
    expect(await screen.findByRole("option", { name: "연결 해제" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "진행률 차트" })).toBeInTheDocument();
  });

  it("'연결 해제'를 고르면 기존 해제 API를 부르고 '연결됨' 대신 'Task 매핑'으로 돌아간다", async () => {
    mockWithUnmapped();
    const unlink = vi.spyOn(githubApi, "unlinkTaskItem").mockResolvedValue(null);
    const linkTask = vi.spyOn(githubApi, "linkTaskItem");
    renderPage();

    const combobox = await screen.findByRole("combobox", { name: "#5 로그인 버그에 연결할 Task" });
    expect(within(card(/^로그인 버그$/)).getByText("연결됨")).toBeInTheDocument();
    expect(combobox).toHaveTextContent("로그인 화면");

    await userEvent.click(combobox);
    await userEvent.click(await screen.findByRole("option", { name: "연결 해제" }));

    await waitFor(() => expect(unlink).toHaveBeenCalledWith("1", "gl-1"));
    expect(linkTask).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(within(card(/^로그인 버그$/)).queryByText("연결됨")).not.toBeInTheDocument()
    );
    expect(screen.getByRole("combobox", { name: "#5 로그인 버그에 연결할 Task" })).toHaveTextContent(
      "Task 매핑"
    );
  });

  it("해제가 실패하면 연결 상태를 그대로 둔다", async () => {
    mockWithUnmapped();
    vi.spyOn(githubApi, "unlinkTaskItem").mockRejectedValue(new TypeError("Failed to fetch"));
    renderPage();

    await userEvent.click(await screen.findByRole("combobox", { name: "#5 로그인 버그에 연결할 Task" }));
    await userEvent.click(await screen.findByRole("option", { name: "연결 해제" }));

    await waitFor(() => expect(githubApi.unlinkTaskItem).toHaveBeenCalledTimes(1));
    expect(within(card(/^로그인 버그$/)).getByText("연결됨")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "#5 로그인 버그에 연결할 Task" })).toHaveTextContent(
      "로그인 화면"
    );
  });

  it("닫힌 선택 상자에서 글자를 쳐도(typeahead) 해제하지 않는다", async () => {
    mockWithUnmapped();
    const unlink = vi.spyOn(githubApi, "unlinkTaskItem").mockResolvedValue(null);
    renderPage();

    const combobox = await screen.findByRole("combobox", { name: "#5 로그인 버그에 연결할 Task" });
    combobox.focus();
    await userEvent.keyboard("연");
    // typeahead 처리가 끝날 시간을 준다
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(unlink).not.toHaveBeenCalled();
    expect(within(card(/^로그인 버그$/)).getByText("연결됨")).toBeInTheDocument();
  });

  it("Task가 삭제된 매핑도 '연결 해제'로 풀 수 있다", async () => {
    mockWithUnmapped();
    vi.spyOn(githubApi, "listProjectLinks").mockResolvedValue([{ ...link, taskId: null }]);
    const unlink = vi.spyOn(githubApi, "unlinkTaskItem").mockResolvedValue(null);
    renderPage();

    await screen.findByText("Task 삭제됨");
    await userEvent.click(screen.getByRole("combobox", { name: "#5 로그인 버그에 연결할 Task" }));
    await userEvent.click(await screen.findByRole("option", { name: "연결 해제" }));

    await waitFor(() => expect(unlink).toHaveBeenCalledWith("1", "gl-1"));
    await waitFor(() => expect(screen.queryByText("Task 삭제됨")).not.toBeInTheDocument());
  });

  it("매핑 등록·다른 Task로 옮기기는 그대로 동작한다", async () => {
    mockWithUnmapped();
    const unlink = vi.spyOn(githubApi, "unlinkTaskItem").mockResolvedValue(null);
    const linkTask = vi.spyOn(githubApi, "linkTaskItem").mockImplementation(async (taskId, input) => ({
      id: `gl-${taskId}`,
      projectId: "1",
      taskId,
      itemType: input.itemType,
      githubItemNumber: input.githubItemNumber,
      githubState: "OPEN",
      lastSyncedAt: null,
    }));
    renderPage();

    // 매핑 없는 PR에 새로 연결: 해제 API는 부르지 않는다.
    await userEvent.click(await screen.findByRole("combobox", { name: "#9 차트 색 버그에 연결할 Task" }));
    await userEvent.click(await screen.findByRole("option", { name: "진행률 차트" }));
    await waitFor(() =>
      expect(linkTask).toHaveBeenCalledWith("t-chart", { itemType: "pr", githubItemNumber: 9 })
    );
    expect(unlink).not.toHaveBeenCalled();
    await waitFor(() => expect(within(card(/^차트 색 버그$/)).getByText("연결됨")).toBeInTheDocument());

    // 연결된 Issue를 다른 Task로: 기존 매핑을 먼저 풀고 새로 건다.
    await userEvent.click(screen.getByRole("combobox", { name: "#5 로그인 버그에 연결할 Task" }));
    await userEvent.click(await screen.findByRole("option", { name: "진행률 차트" }));
    await waitFor(() => expect(unlink).toHaveBeenCalledWith("1", "gl-1"));
    await waitFor(() =>
      expect(linkTask).toHaveBeenCalledWith("t-chart", { itemType: "issue", githubItemNumber: 5 })
    );
  });
});

describe("Issue를 만든 뒤 다시 불러오기 실패", () => {
  it("목록은 그대로 두고 새로고침 실패만 알린다", async () => {
    const { listIssues } = mockLoad("o/r");
    listIssues.mockResolvedValueOnce([issue]).mockRejectedValue(new TypeError("Failed to fetch"));
    vi.spyOn(githubApi, "getIssueDraft").mockResolvedValue({
      title: "진행률 차트",
      body: "Task: t-chart",
    });
    vi.spyOn(githubApi, "createIssueFromTask").mockResolvedValue({
      issue: { ...issue, number: 6, title: "진행률 차트" },
      link: { ...link, id: "gl-2", taskId: "t-chart", githubItemNumber: 6 },
    });
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "Task로 Issue 만들기" }));
    const picker = await screen.findByRole("dialog", { name: "어떤 Task로 만들까요?" });
    await userEvent.click(within(picker).getByRole("radio", { name: /진행률 차트/ }));
    await userEvent.click(within(picker).getByRole("button", { name: "다음" }));
    await userEvent.click(await screen.findByRole("button", { name: "GitHub에 Issue 만들기" }));
    await screen.findByText("#6 Issue를 만들었어요");
    await userEvent.click(screen.getByRole("button", { name: "닫기" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("목록을 새로 불러오지 못했어요");
    expect(within(alert).getByRole("button", { name: /다시 시도/ })).toBeInTheDocument();
    expect(screen.getByText("로그인 버그")).toBeInTheDocument();
    expect(screen.queryByText("Issue/PR 목록을 불러오지 못했어요")).not.toBeInTheDocument();
  });
});

describe("매핑 조회 실패 시 Issue 만들기(최종 리뷰)", () => {
  it("연결 여부를 모르면 중복 확인을 할 수 없으므로 Issue 만들기를 막고 이유를 알린다", async () => {
    mockLoad("o/r");
    vi.spyOn(githubApi, "listProjectLinks").mockRejectedValue(new TypeError("Failed to fetch"));
    renderPage();

    const button = await screen.findByRole("button", { name: "Task로 Issue 만들기" });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(/연결 정보를 불러오지 못해/);
  });
});
