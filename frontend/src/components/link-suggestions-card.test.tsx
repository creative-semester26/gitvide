import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { LinkSuggestionsCard } from "@/components/link-suggestions-card";
import { ApiError } from "@/lib/api";
import { githubApi } from "@/lib/services/github";
import type { LinkSuggestion, TaskGithubLink } from "@/lib/domains/github";

/** 매핑 자동 추천 카드(10회차 D 제안 → 11회차 A 서버 구현, 계약 그대로). */

const member: LinkSuggestion = {
  id: "ls1",
  itemType: "pr",
  githubItemNumber: 38,
  title: "매핑 추천 카드",
  htmlUrl: "https://github.com/o/r/pull/38",
  author: "yujin-choi",
  authorAssociation: "MEMBER",
  headRepoIsFork: false,
  branch: "task/t4-2-x",
  githubState: "OPEN",
  taskId: "t4-2",
  taskTitle: "Issue/PR 매핑 UI",
  reason: "BRANCH",
};

const outsider: LinkSuggestion = {
  ...member,
  id: "ls2",
  githubItemNumber: 27,
  title: "README 오타 수정",
  author: "outside-contributor",
  authorAssociation: "NONE",
  headRepoIsFork: true,
  githubState: "CLOSED",
  taskId: "t2-3",
  taskTitle: "진행률 계산",
  reason: "BODY",
};

const link: TaskGithubLink = {
  id: "gl9",
  projectId: "1",
  taskId: "t4-2",
  itemType: "pr",
  githubItemNumber: 38,
  githubState: "OPEN",
  lastSyncedAt: null,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("LinkSuggestionsCard", () => {
  it("추천 수와 각 추천의 PR·근거·대상 Task를 보여 준다", async () => {
    vi.spyOn(githubApi, "listLinkSuggestions").mockResolvedValue([member, outsider]);
    render(<LinkSuggestionsCard projectId="1" onLinked={vi.fn()} />);

    expect(await screen.findByText("추천 연결 2건")).toBeInTheDocument();
    const row = screen.getByRole("listitem", { name: /#38/ });
    expect(within(row).getByText("매핑 추천 카드")).toBeInTheDocument();
    expect(within(row).getByText("브랜치 이름")).toBeInTheDocument();
    expect(within(row).getByText(/Issue\/PR 매핑 UI/)).toBeInTheDocument();
    expect(within(row).queryByText("외부 기여자")).not.toBeInTheDocument();
  });

  it("외부 기여자나 포크 PR은 경고 뱃지를 붙인다", async () => {
    vi.spyOn(githubApi, "listLinkSuggestions").mockResolvedValue([outsider]);
    render(<LinkSuggestionsCard projectId="1" onLinked={vi.fn()} />);

    const row = await screen.findByRole("listitem", { name: /#27/ });
    expect(within(row).getByText("외부 기여자")).toBeInTheDocument();
    expect(within(row).getByText("PR 본문")).toBeInTheDocument();
  });

  it("내용 기반 추천(CONTENT)은 '내용 유사' 뱃지와 겹친 낱말을 보여 준다", async () => {
    vi.spyOn(githubApi, "listLinkSuggestions").mockResolvedValue([
      {
        ...member,
        id: "ls3",
        githubItemNumber: 41,
        title: "feat(auth): implement GitHub OAuth login flow",
        branch: "feature/oauth",
        taskTitle: "GitHub OAuth 로그인 흐름 구현",
        reason: "CONTENT",
        matchedTerms: ["GitHub", "OAuth", "로그인", "흐름"],
      },
    ]);
    render(<LinkSuggestionsCard projectId="1" onLinked={vi.fn()} />);

    const row = await screen.findByRole("listitem", { name: /#41/ });
    expect(within(row).getByText("내용 유사")).toBeInTheDocument();
    expect(within(row).getByText("겹친 낱말: GitHub · OAuth · 로그인 · 흐름")).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: /연결/ })).toBeEnabled();
  });

  it("표기 기반 추천은 근거 낱말 줄을 보이지 않고, matchedTerms가 없는 예전 응답도 그대로 그린다", async () => {
    vi.spyOn(githubApi, "listLinkSuggestions").mockResolvedValue([
      { ...member, matchedTerms: [] },
      outsider, // matchedTerms 필드 없음(12회차 이전 서버)
    ]);
    render(<LinkSuggestionsCard projectId="1" onLinked={vi.fn()} />);

    expect(await screen.findByText("추천 연결 2건")).toBeInTheDocument();
    expect(screen.queryByText(/겹친 낱말/)).not.toBeInTheDocument();
  });

  it("모르는 추천 이유가 오면 빈 뱃지 대신 원래 값을 보여 준다", async () => {
    vi.spyOn(githubApi, "listLinkSuggestions").mockResolvedValue([
      { ...member, reason: "FUTURE" as unknown as LinkSuggestion["reason"] },
    ]);
    render(<LinkSuggestionsCard projectId="1" onLinked={vi.fn()} />);

    const row = await screen.findByRole("listitem", { name: /#38/ });
    expect(within(row).getByText("FUTURE")).toBeInTheDocument();
  });

  it("작성자를 알 수 없으면(탈퇴 계정, null) '알 수 없는 작성자'로 쓰고 외부 기여자로 경고한다", async () => {
    vi.spyOn(githubApi, "listLinkSuggestions").mockResolvedValue([
      { ...member, author: null, authorAssociation: null },
    ]);
    render(<LinkSuggestionsCard projectId="1" onLinked={vi.fn()} />);

    const row = await screen.findByRole("listitem", { name: /#38/ });
    expect(within(row).getByText(/알 수 없는 작성자/)).toBeInTheDocument();
    expect(within(row).queryByText(/null/)).not.toBeInTheDocument();
    expect(within(row).getByText("외부 기여자")).toBeInTheDocument();
  });

  it("연결하면 수락 API를 한 번 부르고 줄을 지운 뒤 onLinked를 부른다", async () => {
    vi.spyOn(githubApi, "listLinkSuggestions").mockResolvedValue([member, outsider]);
    const accept = vi.spyOn(githubApi, "acceptLinkSuggestion").mockResolvedValue(link);
    const onLinked = vi.fn();
    render(<LinkSuggestionsCard projectId="1" onLinked={onLinked} />);

    const row = await screen.findByRole("listitem", { name: /#38/ });
    await userEvent.click(within(row).getByRole("button", { name: /연결/ }));

    expect(accept).toHaveBeenCalledTimes(1);
    expect(accept).toHaveBeenCalledWith("1", "ls1");
    await waitFor(() =>
      expect(screen.queryByRole("listitem", { name: /#38/ })).not.toBeInTheDocument()
    );
    expect(screen.getByText("추천 연결 1건")).toBeInTheDocument();
    expect(onLinked).toHaveBeenCalledTimes(1);
  });

  it("무시하면 무시 API를 부르고 줄을 지운다", async () => {
    vi.spyOn(githubApi, "listLinkSuggestions").mockResolvedValue([member]);
    const dismiss = vi.spyOn(githubApi, "dismissLinkSuggestion").mockResolvedValue(null);
    render(<LinkSuggestionsCard projectId="1" onLinked={vi.fn()} />);

    const row = await screen.findByRole("listitem", { name: /#38/ });
    await userEvent.click(within(row).getByRole("button", { name: /무시/ }));

    expect(dismiss).toHaveBeenCalledWith("1", "ls1");
    await waitFor(() => expect(screen.queryByText(/추천 연결/)).not.toBeInTheDocument());
  });

  it("추천이 없으면 카드를 그리지 않는다", async () => {
    const list = vi.spyOn(githubApi, "listLinkSuggestions").mockResolvedValue([]);
    const { container } = render(<LinkSuggestionsCard projectId="1" onLinked={vi.fn()} />);
    await waitFor(() => expect(list).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("실제 서버에 추천 API가 없으면(404) 토스트 없이 카드를 숨긴다", async () => {
    const error = vi.spyOn(toast, "error");
    const list = vi
      .spyOn(githubApi, "listLinkSuggestions")
      .mockRejectedValue(new ApiError("Cannot GET", { status: 404 }));
    const { container } = render(<LinkSuggestionsCard projectId="1" onLinked={vi.fn()} />);
    await waitFor(() => expect(list).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
    expect(error).not.toHaveBeenCalled();
  });

  it("그 밖의 조회 실패는 카드 안에 작게 알린다", async () => {
    vi.spyOn(githubApi, "listLinkSuggestions").mockRejectedValue(new TypeError("Failed to fetch"));
    render(<LinkSuggestionsCard projectId="1" onLinked={vi.fn()} />);
    expect(await screen.findByText("추천 연결을 불러오지 못했어요")).toBeInTheDocument();
  });
});
