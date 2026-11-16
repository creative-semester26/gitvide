import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { toast } from "sonner";
import { GithubSyncButton, SYNC_WAIT_INTERVAL_MS } from "@/components/github-sync-button";
import { ApiError } from "@/lib/api";
import { githubApi } from "@/lib/services/github";
import { projectApi } from "@/lib/services/project";
import { mockProjects } from "@/lib/domains/project";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("GithubSyncButton", () => {
  it("동기화한 적이 없으면 그렇다고, 있으면 마지막 동기화 시각을 늘 보여준다", () => {
    const { rerender } = render(<GithubSyncButton projectId="1" lastSyncedAt={null} />);
    expect(screen.getByText("아직 동기화하지 않았어요")).toBeInTheDocument();

    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    rerender(<GithubSyncButton projectId="1" lastSyncedAt={tenMinutesAgo} />);
    expect(screen.getByText("10분 전")).toHaveAttribute("datetime", tenMinutesAgo);
  });

  it("동기화가 끝나면 새 시각과 추천 건수를 알리고 화면을 다시 불러온다", async () => {
    const syncedAt = new Date().toISOString();
    vi.spyOn(githubApi, "sync").mockResolvedValue({ syncedAt, updatedTaskCount: 2, suggestedCount: 1 });
    const onSynced = vi.fn();
    render(<GithubSyncButton projectId="1" lastSyncedAt={null} onSynced={onSynced} />);

    fireEvent.click(screen.getByRole("button", { name: /GitHub 동기화/ }));

    expect(await screen.findByText("방금 전")).toBeInTheDocument();
    expect(onSynced).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith(
      expect.stringContaining("Task 2건이 완료로 바뀌었어요 · 새 매핑 추천 1건")
    );
  });

  it("409 SYNC_IN_PROGRESS면 실패로 띄우지 않고, 다른 팀원의 동기화가 끝나면 결과를 불러온다", async () => {
    vi.useFakeTimers();
    vi.spyOn(githubApi, "sync").mockRejectedValue(
      new ApiError("이미 동기화가 진행 중입니다.", { status: 409, code: "SYNC_IN_PROGRESS" })
    );
    const finishedAt = new Date().toISOString();
    vi.spyOn(projectApi, "get")
      .mockResolvedValueOnce({ ...mockProjects[0], lastSyncedAt: null })
      .mockResolvedValueOnce({ ...mockProjects[0], lastSyncedAt: finishedAt });
    const onSynced = vi.fn();
    render(<GithubSyncButton projectId="1" lastSyncedAt={null} onSynced={onSynced} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /GitHub 동기화/ }));
    });
    expect(screen.getByRole("button", { name: /다른 팀원이 동기화 중/ })).toBeDisabled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(SYNC_WAIT_INTERVAL_MS * 2);
    });

    expect(toast.error).not.toHaveBeenCalled();
    expect(onSynced).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /GitHub 동기화/ })).toBeEnabled();
    expect(screen.getByText("방금 전")).toBeInTheDocument();
  });
});
