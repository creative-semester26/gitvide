import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  DocumentPicker,
  DraftDocumentsSummary,
} from "@/app/projects/[id]/tasks/from-repository/document-picker";
import { ApiError } from "@/lib/api";
import { githubApi } from "@/lib/services/github";
import type { RepositoryDocumentList } from "@/lib/domains/github";

/** 레포 분해 시작 카드의 "함께 읽을 문서 고르기"(설계 2026-11-20, 방식 A) */

const list: RepositoryDocumentList = {
  files: [
    { path: "CONTRIBUTING.md", size: 2048 },
    { path: "docs/plan.md", size: 1530 },
    { path: "notes/meeting.txt", size: 400 },
    { path: "docs/guide/setup.md", size: 900 },
  ],
  truncated: false,
  omittedFileCount: 0,
};

function Harness({ initial = [] as string[] }) {
  const [selected, setSelected] = useState<string[]>(initial);
  return <DocumentPicker projectId="4" selected={selected} onChange={setSelected} disabled={false} />;
}

const toggle = () => screen.getByRole("button", { name: /함께 읽을 문서 고르기/ });

afterEach(() => {
  vi.restoreAllMocks();
});

describe("DocumentPicker", () => {
  it("펼치기 전에는 목록을 부르지 않고, 펼치면 한 번 부른다", async () => {
    const listDocs = vi.spyOn(githubApi, "listRepositoryDocuments").mockResolvedValue(list);
    render(<Harness />);

    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    // 접힌 동안에는 패널이 없으므로 없는 id를 가리키지 않는다.
    expect(toggle()).not.toHaveAttribute("aria-controls");
    expect(listDocs).not.toHaveBeenCalled();

    await userEvent.click(toggle());
    expect(toggle()).toHaveAttribute("aria-expanded", "true");
    const panelId = toggle().getAttribute("aria-controls");
    expect(panelId && document.getElementById(panelId)).toBeTruthy();
    expect(await screen.findByRole("checkbox", { name: "docs/plan.md" })).toBeInTheDocument();
    expect(screen.getByText("1.5KB")).toBeInTheDocument();

    await userEvent.click(toggle());
    await userEvent.click(toggle());
    await screen.findByRole("checkbox", { name: "docs/plan.md" });
    expect(listDocs).toHaveBeenCalledTimes(1);
  });

  it("3개를 고르면 나머지는 막히고, 하나를 빼면 다시 고를 수 있다", async () => {
    vi.spyOn(githubApi, "listRepositoryDocuments").mockResolvedValue(list);
    render(<Harness />);
    await userEvent.click(toggle());

    await userEvent.click(await screen.findByRole("checkbox", { name: "CONTRIBUTING.md" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "docs/plan.md" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "notes/meeting.txt" }));

    expect(screen.getByText("3/3 골랐어요")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "docs/guide/setup.md" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "docs/plan.md" })).toBeEnabled();

    await userEvent.click(screen.getByRole("checkbox", { name: "docs/plan.md" }));
    expect(screen.getByRole("checkbox", { name: "docs/guide/setup.md" })).toBeEnabled();
  });

  it("찾기로 숨긴 문서도 고른 수에 들어가고, 접어도 고른 수를 보여 준다", async () => {
    vi.spyOn(githubApi, "listRepositoryDocuments").mockResolvedValue(list);
    render(<Harness />);
    await userEvent.click(toggle());

    await userEvent.click(await screen.findByRole("checkbox", { name: "docs/plan.md" }));
    await userEvent.type(screen.getByLabelText("문서 이름 찾기"), "meeting");

    expect(screen.queryByRole("checkbox", { name: "docs/plan.md" })).not.toBeInTheDocument();
    expect(screen.getByText("1/3 골랐어요")).toBeInTheDocument();

    await userEvent.click(toggle());
    expect(screen.getByText("1개 고름")).toBeInTheDocument();
  });

  it("불러오기 실패 후 다시 시도하면 목록이 나온다", async () => {
    const listDocs = vi
      .spyOn(githubApi, "listRepositoryDocuments")
      .mockRejectedValueOnce(new ApiError("GitHub 오류", { status: 502, code: "GITHUB_API_ERROR" }))
      .mockResolvedValueOnce(list);
    render(<Harness />);
    await userEvent.click(toggle());

    expect(await screen.findByRole("alert")).toHaveTextContent("문서 목록을 불러오지 못했어요");
    await userEvent.click(screen.getByRole("button", { name: "다시 시도" }));

    expect(await screen.findByRole("checkbox", { name: "docs/plan.md" })).toBeInTheDocument();
    expect(listDocs).toHaveBeenCalledTimes(2);
  });

  it("목록이 비었거나 잘렸으면 안내한다", async () => {
    vi.spyOn(githubApi, "listRepositoryDocuments")
      .mockResolvedValueOnce({ files: [], truncated: false, omittedFileCount: 0 });
    const { unmount } = render(<Harness />);
    await userEvent.click(toggle());
    expect(await screen.findByText("고를 수 있는 .md·.txt 문서가 없어요")).toBeInTheDocument();
    unmount();

    vi.spyOn(githubApi, "listRepositoryDocuments").mockResolvedValue({ ...list, omittedFileCount: 12 });
    render(<Harness />);
    await userEvent.click(toggle());
    expect(await screen.findByText(/목록에 없는 문서가 있을 수 있어요/)).toBeInTheDocument();
  });

  it("찾는 문서가 없으면 알려 준다", async () => {
    vi.spyOn(githubApi, "listRepositoryDocuments").mockResolvedValue(list);
    render(<Harness />);
    await userEvent.click(toggle());
    await screen.findByRole("checkbox", { name: "docs/plan.md" });
    await userEvent.type(screen.getByLabelText("문서 이름 찾기"), "없는문서");
    expect(screen.getByText("찾는 문서가 없어요")).toBeInTheDocument();
  });
});

describe("DraftDocumentsSummary", () => {
  it("읽은 문서는 링크로, 앞부분만 읽은 문서와 못 읽은 이유를 보여 준다", () => {
    render(
      <DraftDocumentsSummary
        documents={[
          { path: "docs/plan.md", htmlUrl: "https://github.com/o/r/blob/main/docs/plan.md", truncated: false },
          { path: "notes/meeting.txt", htmlUrl: null, truncated: true },
        ]}
        skipped={[{ path: "docs/missing.md", reason: "NOT_FOUND" }]}
      />
    );

    expect(screen.getByRole("link", { name: "docs/plan.md" })).toHaveAttribute(
      "href",
      "https://github.com/o/r/blob/main/docs/plan.md"
    );
    expect(screen.queryByRole("link", { name: /meeting/ })).not.toBeInTheDocument();
    expect(screen.getByText(/앞부분만 읽음/)).toBeInTheDocument();
    expect(screen.getByText("docs/missing.md — 파일을 찾지 못했어요")).toBeInTheDocument();
  });

  it("문서를 고르지 않은 초안이면 아무것도 그리지 않는다", () => {
    const { container } = render(<DraftDocumentsSummary documents={undefined} skipped={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });
});
