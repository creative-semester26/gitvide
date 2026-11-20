import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CreateIssueDialog } from "@/components/create-issue-dialog";
import { ApiError } from "@/lib/api";
import { githubApi, type CreatedIssue } from "@/lib/services/github";

/**
 * Task에서 GitHub Issue 만들기(11회차 D): 초안 → 수정 → 생성.
 * 서버 계약은 docs/api/api-github.md "Task에서 GitHub Issue 만들기".
 */

const task = { id: "task-1", title: "JWT 재발급" };
const draft = {
  title: "JWT 재발급",
  body: "## 할 일\n\n- JWT 재발급\n\n---\nTask: task-1",
};
const created: CreatedIssue = {
  issue: {
    number: 77,
    title: "JWT 재발급",
    state: "OPEN",
    htmlUrl: "https://github.com/owner/repo/issues/77",
    assignees: [],
  },
  link: {
    id: "gl-1",
    projectId: "1",
    taskId: "task-1",
    itemType: "issue",
    githubItemNumber: 77,
    githubState: "OPEN",
    lastSyncedAt: "2026-11-14T00:00:00.000Z",
  },
};

function renderDialog(props: Partial<Parameters<typeof CreateIssueDialog>[0]> = {}) {
  return render(
    <CreateIssueDialog
      task={task}
      linkedCount={0}
      open
      onOpenChange={vi.fn()}
      {...props}
    />
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("CreateIssueDialog", () => {
  it("열리면 초안을 한 번 받아 제목·본문에 채운다", async () => {
    const getDraft = vi.spyOn(githubApi, "getIssueDraft").mockResolvedValue(draft);
    renderDialog();

    expect(await screen.findByLabelText("제목")).toHaveValue(draft.title);
    expect(screen.getByLabelText("본문")).toHaveValue(draft.body);
    expect(getDraft).toHaveBeenCalledTimes(1);
    expect(getDraft).toHaveBeenCalledWith("task-1");
  });

  it("초안을 못 받으면 안내하고 다시 시도할 수 있다", async () => {
    const getDraft = vi
      .spyOn(githubApi, "getIssueDraft")
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(draft);
    renderDialog();

    expect(await screen.findByText("초안을 불러오지 못했어요")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /다시 시도/ }));
    expect(await screen.findByLabelText("제목")).toHaveValue(draft.title);
    expect(getDraft).toHaveBeenCalledTimes(2);
  });

  it("초안을 못 받은 이유를 함께 보여 준다", async () => {
    vi.spyOn(githubApi, "getIssueDraft").mockRejectedValue(
      new ApiError("권한 없음", { code: "PROJECT_ACCESS_DENIED", status: 403 })
    );
    renderDialog();
    expect(await screen.findByText("초안을 불러오지 못했어요")).toBeInTheDocument();
    expect(screen.getByText("이 프로젝트에 대한 권한이 없어요")).toBeInTheDocument();
  });

  it("미리보기는 본문을 줄바꿈을 살린 글자로 보여 준다", async () => {
    vi.spyOn(githubApi, "getIssueDraft").mockResolvedValue(draft);
    renderDialog();
    await screen.findByLabelText("본문");

    await userEvent.click(screen.getByRole("button", { name: "미리보기" }));

    const preview = screen.getByTestId("issue-body-preview");
    expect(preview.textContent).toBe(draft.body);
    expect(preview).toHaveClass("whitespace-pre-wrap");
    expect(screen.getByRole("button", { name: "미리보기" })).toHaveAttribute("aria-pressed", "true");
  });

  it("본문에서 Task 줄을 지우면 자동 연결 안내를 보여 주지만 만들 수는 있다", async () => {
    vi.spyOn(githubApi, "getIssueDraft").mockResolvedValue(draft);
    renderDialog();
    const body = await screen.findByLabelText("본문");

    fireEvent.change(body, { target: { value: "## 할 일" } });

    expect(screen.getByText(/PR 자동 연결에 쓰이는 줄이에요/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "GitHub에 Issue 만들기" })).toBeEnabled();
  });

  it("제목이 비면 만들 수 없고, 글자 수를 보여 준다", async () => {
    vi.spyOn(githubApi, "getIssueDraft").mockResolvedValue(draft);
    renderDialog();
    const title = await screen.findByLabelText("제목");

    expect(screen.getByText(`${draft.title.length}/256`)).toBeInTheDocument();
    await userEvent.clear(title);
    expect(screen.getByRole("button", { name: "GitHub에 Issue 만들기" })).toBeDisabled();
  });

  it("빠르게 두 번 눌러도 한 번만 만든다", async () => {
    vi.spyOn(githubApi, "getIssueDraft").mockResolvedValue(draft);
    const create = vi.spyOn(githubApi, "createIssueFromTask").mockResolvedValue(created);
    renderDialog();
    const button = await screen.findByRole("button", { name: "GitHub에 Issue 만들기" });

    fireEvent.click(button);
    fireEvent.click(button);

    await screen.findByText("#77 Issue를 만들었어요");
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("고친 제목·본문으로 만들고, 결과와 GitHub 링크를 보여 준다", async () => {
    vi.spyOn(githubApi, "getIssueDraft").mockResolvedValue(draft);
    const create = vi.spyOn(githubApi, "createIssueFromTask").mockResolvedValue(created);
    const onCreated = vi.fn();
    renderDialog({ onCreated });
    const title = await screen.findByLabelText("제목");

    await userEvent.clear(title);
    await userEvent.type(title, "JWT 재발급 구현");
    await userEvent.click(screen.getByRole("button", { name: "GitHub에 Issue 만들기" }));

    expect(create).toHaveBeenCalledWith("task-1", { title: "JWT 재발급 구현", body: draft.body });
    expect(await screen.findByText("#77 Issue를 만들었어요")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /GitHub에서 보기/ });
    expect(link).toHaveAttribute("href", created.issue.htmlUrl);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noreferrer");
    expect(onCreated).toHaveBeenCalledWith(created);
  });

  it("이미 연결된 Issue/PR이 있으면 한 번 더 묻고, 확인해야 만든다", async () => {
    vi.spyOn(githubApi, "getIssueDraft").mockResolvedValue(draft);
    const create = vi.spyOn(githubApi, "createIssueFromTask").mockResolvedValue(created);
    renderDialog({ linkedCount: 2 });

    await userEvent.click(await screen.findByRole("button", { name: "GitHub에 Issue 만들기" }));
    expect(
      screen.getByText("이미 연결된 Issue/PR이 2건 있어요. 그래도 만들까요?")
    ).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();

    // 확인 문구를 읽고 누르는 흐름(더블클릭 방지 시간 400ms 이후)
    await new Promise((resolve) => setTimeout(resolve, 450));
    await userEvent.click(screen.getByRole("button", { name: "그래도 만들기" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
  });

  it("만들지 못하면 이유를 보여 주고 입력은 그대로 둔다", async () => {
    vi.spyOn(githubApi, "getIssueDraft").mockResolvedValue(draft);
    vi.spyOn(githubApi, "createIssueFromTask").mockRejectedValue(
      new ApiError("denied", { code: "GITHUB_REPOSITORY_NOT_ACCESSIBLE", status: 403 })
    );
    renderDialog();
    const title = await screen.findByLabelText("제목");

    await userEvent.click(screen.getByRole("button", { name: "GitHub에 Issue 만들기" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/저장소/);
    expect(title).toHaveValue(draft.title);
    expect(screen.getByRole("button", { name: "GitHub에 Issue 만들기" })).toBeEnabled();
  });
});

describe("CreateIssueDialog 확인 단계 연타 방지(최종 리뷰)", () => {
  it("확인 단계로 바뀐 직후 같은 자리를 다시 눌러도 바로 만들지 않고, 잠시 뒤 눌러야 만든다", async () => {
    vi.spyOn(githubApi, "getIssueDraft").mockResolvedValue(draft);
    const create = vi.spyOn(githubApi, "createIssueFromTask").mockResolvedValue(created);
    renderDialog({ linkedCount: 1 });

    fireEvent.click(await screen.findByRole("button", { name: "GitHub에 Issue 만들기" }));
    // 더블클릭의 두 번째 클릭이 같은 자리에 나타난 "그래도 만들기"에 맞는 경우
    fireEvent.click(screen.getByRole("button", { name: "그래도 만들기" }));
    expect(create).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "돌아가기" })).toHaveFocus();

    await new Promise((resolve) => setTimeout(resolve, 450));
    fireEvent.click(screen.getByRole("button", { name: "그래도 만들기" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
  });
});

describe("CreateIssueDialog — AI 초안(팀원 B 11회차, 11회차 C 연결)", () => {
  it("열 때는 AI를 부르지 않고, 누르면 AI 초안으로 제목·본문을 바꾼다", async () => {
    vi.spyOn(githubApi, "getIssueDraft").mockResolvedValue(draft);
    const aiDraft = vi.spyOn(githubApi, "getIssueAiDraft").mockResolvedValue({
      title: "JWT Access 토큰 재발급 구현",
      body: "## 개요\n\n만료 토큰 재발급\n\n---\nTask: task-1",
      source: { readmeIncluded: true, readmeTruncated: false },
    });
    renderDialog();

    await screen.findByLabelText("제목");
    expect(aiDraft).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "AI로 초안 쓰기" }));
    await waitFor(() =>
      expect(screen.getByLabelText("제목")).toHaveValue("JWT Access 토큰 재발급 구현")
    );
    expect(screen.getByText(/README를 읽고 쓴 초안/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "AI로 다시 쓰기" })).toBeEnabled();
  });

  it("AI 초안이 실패하면 기본 초안을 그대로 두고 이유를 알린다", async () => {
    vi.spyOn(githubApi, "getIssueDraft").mockResolvedValue(draft);
    vi.spyOn(githubApi, "getIssueAiDraft").mockRejectedValue(
      new ApiError("한도 초과", { status: 429, code: "AI_RATE_LIMIT_EXCEEDED" })
    );
    renderDialog();

    await screen.findByLabelText("제목");
    await userEvent.click(screen.getByRole("button", { name: "AI로 초안 쓰기" }));

    expect(await screen.findByText(/기본 초안을 그대로 둘게요/)).toBeInTheDocument();
    expect(screen.getByLabelText("제목")).toHaveValue(draft.title);
  });
});

describe("CreateIssueDialog — AI 초안 점검(11회차 D)", () => {
  const ai = {
    title: "AI 제목",
    body: "## 개요\n\nAI 본문\n\n---\nTask: task-1",
    source: { readmeIncluded: true, readmeTruncated: false },
  };

  it("고친 내용을 AI 초안으로 바꾸면 되돌리기로 고친 내용을 돌려받는다", async () => {
    vi.spyOn(githubApi, "getIssueDraft").mockResolvedValue(draft);
    vi.spyOn(githubApi, "getIssueAiDraft").mockResolvedValue(ai);
    renderDialog();

    const title = await screen.findByLabelText("제목");
    await userEvent.clear(title);
    await userEvent.type(title, "내가 고친 제목");
    await userEvent.click(screen.getByRole("button", { name: "AI로 초안 쓰기" }));
    await waitFor(() => expect(screen.getByLabelText("제목")).toHaveValue("AI 제목"));

    await userEvent.click(screen.getByRole("button", { name: "AI 초안 전으로 되돌리기" }));
    expect(screen.getByLabelText("제목")).toHaveValue("내가 고친 제목");
    expect(screen.getByLabelText("본문")).toHaveValue(draft.body);
    expect(screen.queryByRole("button", { name: "AI 초안 전으로 되돌리기" })).not.toBeInTheDocument();
  });

  it("다시 쓰기가 실패해도 고친 내용으로 되돌릴 기회는 남는다", async () => {
    vi.spyOn(githubApi, "getIssueDraft").mockResolvedValue(draft);
    vi.spyOn(githubApi, "getIssueAiDraft")
      .mockResolvedValueOnce(ai)
      .mockRejectedValueOnce(new ApiError("한도 초과", { status: 429, code: "AI_RATE_LIMIT_EXCEEDED" }));
    renderDialog();

    const title = await screen.findByLabelText("제목");
    await userEvent.clear(title);
    await userEvent.type(title, "내가 고친 제목");
    await userEvent.click(screen.getByRole("button", { name: "AI로 초안 쓰기" }));
    await userEvent.click(await screen.findByRole("button", { name: "AI로 다시 쓰기" }));
    await screen.findByText(/지금 초안을 그대로 둘게요/);

    await userEvent.click(screen.getByRole("button", { name: "AI 초안 전으로 되돌리기" }));
    expect(screen.getByLabelText("제목")).toHaveValue("내가 고친 제목");
  });

  it("AI가 쓰는 동안 제목·본문 입력과 만들기를 막는다", async () => {
    vi.spyOn(githubApi, "getIssueDraft").mockResolvedValue(draft);
    vi.spyOn(githubApi, "getIssueAiDraft").mockReturnValue(new Promise(() => {}));
    renderDialog();

    await screen.findByLabelText("제목");
    await userEvent.click(screen.getByRole("button", { name: "AI로 초안 쓰기" }));

    expect(screen.getByLabelText("제목")).toBeDisabled();
    expect(screen.getByLabelText("본문")).toBeDisabled();
    expect(screen.getByRole("button", { name: "GitHub에 Issue 만들기" })).toBeDisabled();
  });

  it("다시 쓰기가 실패하면 지금 AI 초안을 그대로 둔다고 알린다", async () => {
    vi.spyOn(githubApi, "getIssueDraft").mockResolvedValue(draft);
    vi.spyOn(githubApi, "getIssueAiDraft")
      .mockResolvedValueOnce(ai)
      .mockRejectedValueOnce(new ApiError("실패", { status: 500, code: "INTERNAL_SERVER_ERROR" }));
    renderDialog();

    await screen.findByLabelText("제목");
    await userEvent.click(screen.getByRole("button", { name: "AI로 초안 쓰기" }));
    await userEvent.click(await screen.findByRole("button", { name: "AI로 다시 쓰기" }));

    expect(await screen.findByText(/지금 초안을 그대로 둘게요/)).toBeInTheDocument();
    expect(screen.queryByText(/기본 초안을 그대로 둘게요/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("제목")).toHaveValue("AI 제목");
    expect(screen.getByRole("button", { name: "AI로 다시 쓰기" })).toBeEnabled();
  });

  it("AI 버튼을 연달아 눌러도 AI는 한 번만 부른다(호출 한도)", async () => {
    vi.spyOn(githubApi, "getIssueDraft").mockResolvedValue(draft);
    const aiDraft = vi.spyOn(githubApi, "getIssueAiDraft").mockResolvedValue(ai);
    renderDialog();

    await screen.findByLabelText("제목");
    const button = screen.getByRole("button", { name: "AI로 초안 쓰기" });
    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => expect(screen.getByLabelText("제목")).toHaveValue("AI 제목"));
    expect(aiDraft).toHaveBeenCalledTimes(1);
  });
});
