import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { authApi, type UserProfile } from "@/lib/services/auth";
import { githubConnectionLabel, resetUserProfile, useGithubConnected } from "@/lib/user-profile";

const profile = (githubConnected: boolean): UserProfile => ({
  id: "u1",
  githubId: "1",
  githubLogin: "tester",
  name: "tester",
  profileUrl: null,
  githubConnected,
  createdAt: "2026-10-27T00:00:00.000Z",
});

afterEach(() => {
  vi.restoreAllMocks();
  resetUserProfile();
});

describe("useGithubConnected", () => {
  it("처음에는 확인 중(undefined)이고, /users/me 응답의 githubConnected로 바뀐다", async () => {
    vi.spyOn(authApi, "me").mockResolvedValue(profile(false));
    const { result } = renderHook(() => useGithubConnected());
    expect(result.current).toBeUndefined();
    await waitFor(() => expect(result.current).toBe(false));
  });

  it("여러 화면이 써도 /users/me는 한 번만 부른다", async () => {
    const me = vi.spyOn(authApi, "me").mockResolvedValue(profile(true));
    const a = renderHook(() => useGithubConnected());
    const b = renderHook(() => useGithubConnected());
    await waitFor(() => expect(a.result.current).toBe(true));
    await waitFor(() => expect(b.result.current).toBe(true));
    expect(me).toHaveBeenCalledTimes(1);
  });

  it("조회에 실패하면 null이 되고, 다음에는 다시 요청한다", async () => {
    const me = vi.spyOn(authApi, "me").mockRejectedValueOnce(new Error("network"));
    const first = renderHook(() => useGithubConnected());
    await waitFor(() => expect(first.result.current).toBeNull());

    me.mockResolvedValueOnce(profile(true));
    const second = renderHook(() => useGithubConnected());
    await waitFor(() => expect(second.result.current).toBe(true));
    expect(me).toHaveBeenCalledTimes(2);
  });

  it("로그아웃(resetUserProfile) 뒤에는 다시 요청한다", async () => {
    const me = vi.spyOn(authApi, "me").mockResolvedValue(profile(true));
    const first = renderHook(() => useGithubConnected());
    await waitFor(() => expect(first.result.current).toBe(true));
    resetUserProfile();
    const second = renderHook(() => useGithubConnected());
    await waitFor(() => expect(second.result.current).toBe(true));
    expect(me).toHaveBeenCalledTimes(2);
  });
});

describe("githubConnectionLabel", () => {
  it("상태마다 다른 문구를 준다", () => {
    expect(githubConnectionLabel(undefined)).toBe("GitHub 연동 상태 확인 중");
    expect(githubConnectionLabel(null)).toBe("GitHub 연동 상태를 확인하지 못했어요");
    expect(githubConnectionLabel(true)).toBe("GitHub 계정 연동됨");
    expect(githubConnectionLabel(false)).toContain("다시 로그인");
  });
});
