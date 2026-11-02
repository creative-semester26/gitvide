import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authApi } from "@/lib/services/auth";
import { session } from "@/lib/session";

/**
 * 로그인 여부 판단(보호된 화면 진입)과 로그아웃 정리를 검증한다.
 * 목 API 모드와 실제 API 모드는 로그인 기준이 다르므로(세션 정보 vs Access 토큰)
 * 공통 API 계층을 대체해 모드와 토큰 상태를 직접 정한다.
 */

const api = vi.hoisted(() => ({
  mockMode: true,
  hasToken: false,
  refresh: vi.fn<() => Promise<string>>(),
  post: vi.fn<() => Promise<null>>(),
  get: vi.fn<(url: string) => Promise<unknown>>(),
  fetch: vi.fn<(url: string, init?: RequestInit) => Promise<null>>(),
  setToken: vi.fn<(token: string | null) => void>(),
}));

vi.mock("@/lib/api", () => ({
  get usesMockApi() {
    return api.mockMode;
  },
  hasAccessToken: () => api.hasToken,
  refreshAccessToken: () => api.refresh(),
  apiPost: () => api.post(),
  apiGet: (url: string) => api.get(url),
  apiFetch: (url: string, init?: RequestInit) => api.fetch(url, init),
  setAccessToken: (token: string | null) => api.setToken(token),
  resolveApiUrl: (path: string) => path,
}));

beforeEach(() => {
  api.mockMode = true;
  api.hasToken = false;
  api.refresh.mockReset();
  api.post.mockReset().mockResolvedValue(null);
  api.get.mockReset().mockResolvedValue({ name: "testuser", profileUrl: null });
  api.fetch.mockReset().mockResolvedValue(null);
  api.setToken.mockReset();
});

afterEach(() => {
  session.clear();
});

describe("로그인 여부 확인 (목 API 모드)", () => {
  it("목업 로그인으로 저장한 세션 정보가 있으면 로그인 상태다", async () => {
    session.set({ name: "testuser", avatarUrl: null });
    await expect(authApi.ensureSignedIn()).resolves.toBe(true);
  });

  it("세션 정보가 없으면 로그인되지 않은 상태다", async () => {
    await expect(authApi.ensureSignedIn()).resolves.toBe(false);
  });
});

describe("로그인 여부 확인 (실제 API 모드)", () => {
  beforeEach(() => {
    api.mockMode = false;
  });

  it("메모리에 Access 토큰이 있으면 재발급 없이 로그인 상태다", async () => {
    api.hasToken = true;
    await expect(authApi.ensureSignedIn()).resolves.toBe(true);
    expect(api.refresh).not.toHaveBeenCalled();
  });

  it("OAuth 로그인 후에는 세션 정보가 없어도 토큰으로 로그인 상태가 된다", async () => {
    // 세션 정보(화면 표시용)가 아직 없어도 로그인 여부는 Access 토큰으로 판단한다.
    api.hasToken = true;
    expect(session.get()).toBeNull();
    await expect(authApi.ensureSignedIn()).resolves.toBe(true);
  });

  it("새로고침으로 토큰이 사라졌으면 Refresh 쿠키로 재발급해 로그인 상태를 되찾는다", async () => {
    api.refresh.mockResolvedValue("new-token");
    await expect(authApi.ensureSignedIn()).resolves.toBe(true);
    expect(api.refresh).toHaveBeenCalledTimes(1);
  });

  it("새 탭처럼 세션 정보가 비어 있으면 재발급 뒤 /users/me로 이름을 채운다", async () => {
    // 8주차 실서버 확인에서 발견: 콜백을 거치지 않고 들어오면 사이드바에 "사용자"로 나왔다.
    api.refresh.mockResolvedValue("new-token");
    api.get.mockResolvedValue({ name: "김민오", profileUrl: null });
    await expect(authApi.ensureSignedIn()).resolves.toBe(true);
    expect(api.get).toHaveBeenCalledWith("/api/users/me");
    expect(session.get()).toEqual({ name: "김민오", avatarUrl: null });
  });

  it("세션 정보가 이미 있으면 /users/me를 다시 부르지 않는다", async () => {
    session.set({ name: "김민오", avatarUrl: null });
    api.refresh.mockResolvedValue("new-token");
    await expect(authApi.ensureSignedIn()).resolves.toBe(true);
    expect(api.get).not.toHaveBeenCalled();
  });

  it("이름 조회가 실패해도 로그인 상태는 유지한다", async () => {
    api.refresh.mockResolvedValue("new-token");
    api.get.mockRejectedValue(new Error("INTERNAL_SERVER_ERROR"));
    await expect(authApi.ensureSignedIn()).resolves.toBe(true);
  });

  it("재발급마저 실패하면 로그인되지 않은 상태다", async () => {
    api.refresh.mockRejectedValue(new Error("REFRESH_TOKEN_INVALID"));
    await expect(authApi.ensureSignedIn()).resolves.toBe(false);
  });
});

describe("로그아웃", () => {
  it("세션 정보와 메모리의 Access 토큰을 모두 지운다", async () => {
    session.set({ name: "testuser", avatarUrl: null });
    await authApi.logout();
    expect(session.get()).toBeNull();
    expect(api.setToken).toHaveBeenCalledWith(null);
  });

  it("Refresh 쿠키를 실어 보낸다 (교차 출처라 기본값이면 쿠키가 빠져 서버 세션이 남는다)", async () => {
    // 6주차 실서버 확인에서 발견: 쿠키 없이 보내면 서버는 대상 사용자를 못 찾고도 200을 준다.
    await authApi.logout();
    expect(api.fetch).toHaveBeenCalledWith(
      "/api/auth/logout",
      expect.objectContaining({ method: "POST", credentials: "include" })
    );
  });

  it("서버 로그아웃이 실패해도 브라우저의 로그인 정보는 지운다", async () => {
    session.set({ name: "testuser", avatarUrl: null });
    api.fetch.mockRejectedValue(new Error("network"));
    await expect(authApi.logout()).rejects.toThrow("network");
    expect(session.get()).toBeNull();
    expect(api.setToken).toHaveBeenCalledWith(null);
  });
});
