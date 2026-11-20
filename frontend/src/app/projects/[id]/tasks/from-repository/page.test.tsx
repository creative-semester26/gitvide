import { Suspense } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import RepositoryTaskDraftPage from "@/app/projects/[id]/tasks/from-repository/page";
import { ApiError } from "@/lib/api";
import { githubApi } from "@/lib/services/github";
import { projectApi } from "@/lib/services/project";
import type { RepositoryTaskDraft } from "@/lib/domains/github";
import type { Project } from "@/lib/domains/project";
import type { Task } from "@/lib/domains/task";

/**
 * "이 레포로 Task Tree 만들기" 확인 화면(11회차 D, 방식 B).
 * 서버 계약은 docs/api/api-github.md "저장소 기반 Task Tree 초안"(팀원 B, 협의 전 초안).
 */

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
const toastSuccess = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { success: toastSuccess, error: vi.fn() } }));

const REPO = "creative-semester26/docs-site";

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: "4",
    ownerId: "u1",
    name: "문서 사이트 개편",
    description: "설명",
    visibility: "PRIVATE",
    repositoryFullName: REPO,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    myRole: "OWNER",
    memberCount: 3,
    ...overrides,
  };
}

function makeDraft(overrides: Partial<RepositoryTaskDraft> = {}): RepositoryTaskDraft {
  const issue = (number: number, title: string, mapped: boolean) => ({
    number,
    title,
    htmlUrl: `https://github.com/${REPO}/issues/${number}`,
    labels: [],
    mapped,
  });
  return {
    repositoryFullName: REPO,
    readme: { path: "README.md", htmlUrl: `https://github.com/${REPO}/blob/main/README.md` },
    tasks: [
      {
        title: "문서 구조 정리",
        issueNumbers: [3],
        children: [{ title: "검색 기능", issueNumbers: [5], children: [] }],
      },
      { title: "배포 자동화", issueNumbers: [8], children: [] },
    ],
    issues: [
      issue(9, "다크 모드 코드 블록 색 대비", false),
      issue(8, "GitHub Actions로 배포 자동화", true),
      issue(5, "문서 검색 기능 추가", true),
      issue(3, "사이드바 문서 구조 개편", true),
    ],
    source: {
      readmeIncluded: true,
      readmeTruncated: false,
      issueCount: 4,
      omittedIssueCount: 0,
      truncatedIssueBodyCount: 0,
    },
    adjustments: {
      invalidIssueNumbers: [],
      duplicateIssueNumbers: [],
      emptyTitleCount: 0,
      truncatedTitleCount: 0,
      depthLimitedCount: 0,
      droppedTaskCount: 0,
    },
    ...overrides,
  };
}

const existingTask: Task = {
  id: "t1",
  projectId: "1",
  parentId: null,
  title: "기존 Task",
  status: "NOT_STARTED",
  progressRate: 0,
  assignee: null,
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-01T00:00:00.000Z",
  children: [],
};

function setup({
  project = makeProject(),
  tasks = [] as Task[],
  draft = makeDraft(),
}: { project?: Project; tasks?: Task[]; draft?: RepositoryTaskDraft } = {}) {
  vi.spyOn(projectApi, "get").mockResolvedValue(project);
  vi.spyOn(projectApi, "tasks").mockResolvedValue(tasks);
  const create = vi.spyOn(githubApi, "createRepositoryTaskDraft").mockResolvedValue(draft);
  const apply = vi.spyOn(githubApi, "applyRepositoryTaskDraft").mockResolvedValue({
    createdTaskCount: 3,
    createdLinkCount: 3,
    tasks: [],
  });
  const params = Object.assign(Promise.resolve({ id: project.id }), {
    status: "fulfilled",
    value: { id: project.id },
  });
  render(
    <Suspense fallback={null}>
      <RepositoryTaskDraftPage params={params} searchParams={Promise.resolve({})} />
    </Suspense>
  );
  return { create, apply };
}

async function openDraft() {
  await userEvent.click(await screen.findByRole("button", { name: "초안 만들기" }));
  await screen.findByLabelText("문서 구조 정리 제목");
}

function unlinkedSection() {
  return screen.getByRole("region", { name: /연결 안 된 Issue/ });
}

afterEach(() => {
  vi.restoreAllMocks();
  push.mockReset();
  toastSuccess.mockReset();
});

describe("들어가기 전 확인", () => {
  it("들어가기만 해서는 AI 초안을 부르지 않는다", async () => {
    const { create } = setup();
    expect(await screen.findByRole("button", { name: "초안 만들기" })).toBeInTheDocument();
    expect(screen.getByText(REPO)).toBeInTheDocument();
    expect(screen.getByText(/AI 호출 1회/)).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();
  });

  it("Task가 이미 있으면 안내와 Task Tree 링크만 보여 준다", async () => {
    setup({ tasks: [existingTask] });
    expect(await screen.findByText("이미 Task가 있는 프로젝트예요")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Task Tree로 가기" })).toHaveAttribute(
      "href",
      "/projects/4/tasks"
    );
    expect(screen.queryByRole("button", { name: "초안 만들기" })).not.toBeInTheDocument();
  });

  it("저장소가 없으면 연결 안내를 보여 준다", async () => {
    setup({ project: makeProject({ repositoryFullName: null }) });
    expect(await screen.findByText("연결된 Repository가 없어요")).toBeInTheDocument();
  });

  it("불러오기가 실패하면 다시 시도할 수 있다", async () => {
    vi.spyOn(projectApi, "get")
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue(makeProject());
    vi.spyOn(projectApi, "tasks").mockResolvedValue([]);
    const params = Object.assign(Promise.resolve({ id: "4" }), {
      status: "fulfilled",
      value: { id: "4" },
    });
    render(
      <Suspense fallback={null}>
        <RepositoryTaskDraftPage params={params} searchParams={Promise.resolve({})} />
      </Suspense>
    );
    expect(await screen.findByText("프로젝트 정보를 불러오지 못했어요")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /다시 시도/ }));
    expect(await screen.findByRole("button", { name: "초안 만들기" })).toBeInTheDocument();
  });
});

describe("초안 다듬기", () => {
  it("초안 트리와 읽은 자료, 연결 안 된 Issue를 보여 준다", async () => {
    setup();
    await openDraft();

    expect(screen.getByText("README와 열린 Issue 4건을 읽었어요")).toBeInTheDocument();
    expect(screen.getByLabelText("검색 기능 제목")).toHaveValue("검색 기능");
    expect(within(unlinkedSection()).getByText(/#9/)).toBeInTheDocument();
    expect(within(unlinkedSection()).getAllByRole("listitem")).toHaveLength(1);
  });

  it("50건을 넘어 읽지 않은 Issue가 있으면 알려 준다", async () => {
    setup({
      draft: makeDraft({
        source: { ...makeDraft().source, issueCount: 50, omittedIssueCount: 7 },
      }),
    });
    await openDraft();
    expect(screen.getByText(/최근 50건만 읽었어요/)).toBeInTheDocument();
  });

  it("하위가 있는 Task는 한 번 더 묻고 지우며, 붙어 있던 Issue는 연결 안 된 Issue로 간다", async () => {
    setup();
    await openDraft();

    await userEvent.click(screen.getByRole("button", { name: "문서 구조 정리 지우기" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/하위 1개도 함께 지워져요/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "지우기" }));

    await waitFor(() =>
      expect(screen.queryByLabelText("문서 구조 정리 제목")).not.toBeInTheDocument()
    );
    expect(screen.queryByLabelText("검색 기능 제목")).not.toBeInTheDocument();
    expect(within(unlinkedSection()).getAllByRole("listitem")).toHaveLength(3);
  });

  it("하위가 없는 Task는 바로 지운다", async () => {
    setup();
    await openDraft();
    await userEvent.click(screen.getByRole("button", { name: "배포 자동화 지우기" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("배포 자동화 제목")).not.toBeInTheDocument();
  });

  it("Issue 연결을 빼면 연결 안 된 Issue로 간다", async () => {
    setup();
    await openDraft();
    await userEvent.click(screen.getByRole("button", { name: "#8 연결 빼기" }));
    expect(within(unlinkedSection()).getByText(/#8/)).toBeInTheDocument();
  });

  it("제목을 비우면 칸에 오류를 연결하고 저장을 막는다", async () => {
    setup();
    await openDraft();
    const input = screen.getByLabelText("검색 기능 제목");
    await userEvent.clear(input);

    expect(input).toHaveAttribute("aria-invalid", "true");
    const message = screen.getByText("제목을 입력해 주세요");
    expect(input.getAttribute("aria-describedby")).toContain(message.id);
    expect(screen.getByRole("button", { name: /Task \d+개 저장/ })).toBeDisabled();
  });

  it("Task를 모두 지우면 저장할 수 없다고 알린다", async () => {
    setup();
    await openDraft();
    await userEvent.click(screen.getByRole("button", { name: "배포 자동화 지우기" }));
    await userEvent.click(screen.getByRole("button", { name: "문서 구조 정리 지우기" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "지우기" }));

    expect(await screen.findByText("Task가 하나 이상 있어야 저장할 수 있어요")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /저장/ })).toBeDisabled();
  });

  it("다시 만들기는 고친 내용이 사라지고 AI 호출을 쓴다고 묻고 다시 부른다", async () => {
    const { create } = setup();
    await openDraft();
    await userEvent.click(screen.getByRole("button", { name: "다시 만들기" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/AI 호출 1회/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "다시 만들기" }));

    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
  });
});

describe("편집 후 포커스", () => {
  it("하위 없는 Task를 지우면 이웃 Task 제목칸으로 포커스를 옮기고 알린다", async () => {
    setup();
    await openDraft();
    await userEvent.click(screen.getByRole("button", { name: "배포 자동화 지우기" }));

    expect(screen.getByLabelText("문서 구조 정리 제목")).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent("배포 자동화을(를) 지웠어요");
  });

  it("확인 후 하위까지 지우면 대화 상자가 닫힌 뒤 이웃 Task 제목칸으로 포커스가 간다", async () => {
    setup();
    await openDraft();
    await userEvent.click(screen.getByRole("button", { name: "문서 구조 정리 지우기" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "지우기" }));

    await waitFor(() => expect(screen.getByLabelText("배포 자동화 제목")).toHaveFocus());
  });

  it("Issue 연결을 빼면 그 Task 제목칸으로 포커스를 옮기고 알린다", async () => {
    setup();
    await openDraft();
    await userEvent.click(screen.getByRole("button", { name: "#8 연결 빼기" }));

    expect(screen.getByLabelText("배포 자동화 제목")).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent("#8 연결을 뺐어요");
  });
});

describe("저장", () => {
  it("고친 트리를 그대로 보내고 Task Tree로 이동한다", async () => {
    const { apply } = setup();
    await openDraft();
    const input = screen.getByLabelText("배포 자동화 제목");
    await userEvent.clear(input);
    await userEvent.type(input, " 배포 파이프라인 ");
    await userEvent.click(screen.getByRole("button", { name: "#3 연결 빼기" }));

    await userEvent.click(screen.getByRole("button", { name: "Task 3개 저장" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/projects/4/tasks"));
    expect(apply).toHaveBeenCalledWith("4", {
      repositoryFullName: REPO,
      tasks: [
        {
          title: "문서 구조 정리",
          issueNumbers: [],
          children: [{ title: "검색 기능", issueNumbers: [5], children: [] }],
        },
        { title: "배포 파이프라인", issueNumbers: [8], children: [] },
      ],
    });
    expect(toastSuccess).toHaveBeenCalledWith("Task 3개와 Issue 연결 3건을 저장했어요");
  });

  it("연타해도 저장 요청은 한 번만 보낸다", async () => {
    const { apply } = setup();
    let resolve!: () => void;
    apply.mockImplementation(
      () =>
        new Promise((r) => {
          resolve = () => r({ createdTaskCount: 3, createdLinkCount: 3, tasks: [] });
        })
    );
    await openDraft();
    const button = screen.getByRole("button", { name: "Task 3개 저장" });
    await userEvent.dblClick(button);
    await userEvent.click(button);
    resolve();

    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it("그 사이 Task가 생겼으면(409 TASK_TREE_NOT_EMPTY) 알리고 저장을 막는다", async () => {
    const { apply } = setup();
    apply.mockRejectedValue(
      new ApiError("Task가 없는 프로젝트에서만 저장할 수 있습니다.", {
        code: "TASK_TREE_NOT_EMPTY",
        status: 409,
      })
    );
    await openDraft();
    await userEvent.click(screen.getByRole("button", { name: "Task 3개 저장" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("그 사이 Task가 생겼어요");
    expect(within(alert).getByRole("link", { name: "Task Tree로 가기" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Task 3개 저장" })).toBeDisabled();
    expect(push).not.toHaveBeenCalled();
  });

  it.each([
    ["GITHUB_ITEM_NOT_FOUND", 404, "연결된 저장소에서 Issue #5을(를) 찾을 수 없습니다."],
    ["LINK_ALREADY_EXISTS", 409, "Issue #5은(는) 이미 이 프로젝트에 매핑되어 있습니다."],
  ])("%s는 서버가 알려 준 Issue 번호와 함께 그 연결을 빼라고 안내한다(새로고침 권하지 않음)", async (code, status, message) => {
    const { apply } = setup();
    apply.mockRejectedValue(new ApiError(message, { code, status }));
    await openDraft();
    await userEvent.click(screen.getByRole("button", { name: "Task 3개 저장" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(message);
    expect(alert).toHaveTextContent("연결을 빼고 다시 저장해 주세요");
    expect(alert).not.toHaveTextContent("새로고침");
    expect(screen.getByRole("button", { name: "Task 3개 저장" })).toBeEnabled();
  });

  it("그 밖의 오류는 알리고 고친 내용을 그대로 둔다", async () => {
    const { apply } = setup();
    apply.mockRejectedValue(new TypeError("Failed to fetch"));
    await openDraft();
    await userEvent.click(screen.getByRole("button", { name: "Task 3개 저장" }));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByLabelText("검색 기능 제목")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Task 3개 저장" })).toBeEnabled();
  });

  it("초안이 400이면 README도 열린 Issue도 없다고 알린다", async () => {
    const { create } = setup();
    create.mockRejectedValue(
      new ApiError("README와 열린 Issue가 모두 없습니다.", { code: "VALIDATION_ERROR", status: 400 })
    );
    await userEvent.click(await screen.findByRole("button", { name: "초안 만들기" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "README도 열린 Issue도 없어 초안을 만들 수 없어요"
    );
  });
});

describe("함께 읽을 문서 (2026-11-20)", () => {
  const docs = {
    files: [
      { path: "docs/plan.md", size: 1530 },
      { path: "notes/meeting.txt", size: 400 },
    ],
    truncated: false,
    omittedFileCount: 0,
  };

  it("문서를 고르지 않으면 빈 배열로 초안을 만든다", async () => {
    const { create } = setup();
    await openDraft();
    expect(create).toHaveBeenCalledWith("4", []);
  });

  it("고른 문서와 함께 초안을 만들고, 다시 만들기도 같은 문서를 쓴다", async () => {
    vi.spyOn(githubApi, "listRepositoryDocuments").mockResolvedValue(docs);
    const { create } = setup();

    await userEvent.click(await screen.findByRole("button", { name: /함께 읽을 문서 고르기/ }));
    await userEvent.click(await screen.findByRole("checkbox", { name: "docs/plan.md" }));
    await openDraft();
    expect(create).toHaveBeenLastCalledWith("4", ["docs/plan.md"]);

    await userEvent.click(screen.getByRole("button", { name: "다시 만들기" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "다시 만들기" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(create).toHaveBeenLastCalledWith("4", ["docs/plan.md"]);
  });

  it("초안을 받으면 읽은 문서와 못 읽은 이유를 보여 준다", async () => {
    setup({
      draft: makeDraft({
        documents: [
          { path: "docs/plan.md", htmlUrl: `https://github.com/${REPO}/blob/main/docs/plan.md`, truncated: false },
        ],
        skippedDocuments: [{ path: "docs/missing.md", reason: "NOT_FOUND" }],
      }),
    });
    await openDraft();

    expect(screen.getByRole("link", { name: "docs/plan.md" })).toBeInTheDocument();
    expect(screen.getByText("docs/missing.md — 파일을 찾지 못했어요")).toBeInTheDocument();
  });
});

describe("미룬 작은 문제 (2026-11-20)", () => {
  it("제목 오류로 저장이 막히면 저장 버튼에 이유를 붙인다", async () => {
    setup();
    await openDraft();
    await userEvent.clear(screen.getByLabelText("검색 기능 제목"));
    await userEvent.clear(screen.getByLabelText("배포 자동화 제목"));

    const reason = screen.getByText("제목을 고쳐야 저장할 수 있어요 (2곳)");
    const save = screen.getByRole("button", { name: /Task \d+개 저장/ });
    expect(save.getAttribute("aria-describedby")).toContain(reason.id);
  });

  it("409로 막히면 다시 만들기도 막힌다", async () => {
    const { apply } = setup();
    apply.mockRejectedValue(
      new ApiError("Task가 없는 프로젝트에서만 저장할 수 있습니다.", {
        code: "TASK_TREE_NOT_EMPTY",
        status: 409,
      })
    );
    await openDraft();
    await userEvent.click(screen.getByRole("button", { name: "Task 3개 저장" }));
    await screen.findByRole("alert");

    expect(screen.getByRole("button", { name: "다시 만들기" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Task 3개 저장" })).toBeDisabled();
  });

  it("초안 만들기를 연달아 눌러도 한 번만 부른다", async () => {
    const { create } = setup();
    let resolve: (draft: RepositoryTaskDraft) => void = () => {};
    create.mockReturnValue(new Promise((r) => (resolve = r)));
    const button = await screen.findByRole("button", { name: "초안 만들기" });
    button.click();
    button.click();
    resolve(makeDraft());

    await screen.findByLabelText("문서 구조 정리 제목");
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("README 링크가 없으면(htmlUrl null) 초안을 그대로 보여 준다", async () => {
    setup({ draft: makeDraft({ readme: { path: "README.md", htmlUrl: null } }) });
    await openDraft();
    expect(screen.getByLabelText("문서 구조 정리 제목")).toBeInTheDocument();
  });
});
