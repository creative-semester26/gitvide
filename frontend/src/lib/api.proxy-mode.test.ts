import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 배포용 동일 출처 프록시 모드(NEXT_PUBLIC_API_BASE_URL=/api)에서 요청이 어디로 나가는지 확인한다.
 * 브라우저는 프론트 주소의 /api/*로만 요청하고, Next rewrites가 백엔드 /*로 전달한다(src/lib/api-proxy.ts).
 * api.ts는 모듈을 불러올 때 환경변수를 읽으므로, 값을 바꾼 뒤 모듈을 새로 불러온다.
 */
async function loadInProxyMode() {
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "/api");
  vi.resetModules();
  const api = await import("@/lib/api");
  const { authApi } = await import("@/lib/services/auth");
  return { api, authApi };
}

function respond(body: unknown, status = 200) {
  return vi.fn().mockResolvedValue({ status, json: async () => body } as unknown as Response);
}

const calledUrl = (fetchMock: ReturnType<typeof vi.fn>, index = 0) => fetchMock.mock.calls[index][0];
const calledInit = (fetchMock: ReturnType<typeof vi.fn>, index = 0) => fetchMock.mock.calls[index][1] as RequestInit;

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("프록시 모드 (NEXT_PUBLIC_API_BASE_URL=/api)", () => {
  it("목 API가 아니라 실제 API 모드로 동작한다", async () => {
    const { api } = await loadInProxyMode();

    expect(api.usesMockApi).toBe(false);
  });

  it("로그인 시작은 같은 출처 /api/auth/github로 페이지를 이동한다", async () => {
    const { authApi } = await loadInProxyMode();

    expect(authApi.githubLoginUrl()).toBe("/api/auth/github");
  });

  it("refresh는 같은 출처 /api/auth/refresh로 쿠키를 실어 POST한다", async () => {
    const { api, authApi } = await loadInProxyMode();
    const fetchMock = respond({ success: true, data: { accessToken: "access-1" } });
    vi.stubGlobal("fetch", fetchMock);

    await authApi.refresh();

    expect(calledUrl(fetchMock)).toBe("/api/auth/refresh");
    expect(calledInit(fetchMock)).toMatchObject({ method: "POST", credentials: "include" });
    expect(api.hasAccessToken()).toBe(true);
  });

  it("logout은 같은 출처 /api/auth/logout으로 쿠키를 실어 POST하고 토큰을 지운다", async () => {
    const { api, authApi } = await loadInProxyMode();
    api.setAccessToken("access-1");
    const fetchMock = respond({ success: true, data: null });
    vi.stubGlobal("fetch", fetchMock);

    await authApi.logout();

    expect(calledUrl(fetchMock)).toBe("/api/auth/logout");
    expect(calledInit(fetchMock)).toMatchObject({ method: "POST", credentials: "include" });
    expect(api.hasAccessToken()).toBe(false);
  });

  it("일반 API는 /api 경로 그대로 Authorization 헤더를 붙여 보낸다", async () => {
    const { api } = await loadInProxyMode();
    api.setAccessToken("access-1");
    const fetchMock = respond({ success: true, data: [] });
    vi.stubGlobal("fetch", fetchMock);

    await api.apiGet(api.withQuery("/api/projects/p1/github/issues", { state: "OPEN" }));
    await api.apiPost("/api/projects", { name: "GitVide" });

    expect(calledUrl(fetchMock, 0)).toBe("/api/projects/p1/github/issues?state=OPEN");
    expect(new Headers(calledInit(fetchMock, 0).headers).get("Authorization")).toBe("Bearer access-1");
    expect(calledUrl(fetchMock, 1)).toBe("/api/projects");
    expect(calledInit(fetchMock, 1)).toMatchObject({ method: "POST", body: JSON.stringify({ name: "GitVide" }) });
  });

  it("Access 토큰이 만료되면 /api/auth/refresh로 재발급한 뒤 원래 요청을 다시 보낸다", async () => {
    const { api } = await loadInProxyMode();
    api.setAccessToken("expired");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        status: 401,
        json: async () => ({ success: false, errorCode: "TOKEN_EXPIRED", message: "만료" }),
      })
      .mockResolvedValueOnce({ status: 200, json: async () => ({ success: true, data: { accessToken: "fresh" } }) })
      .mockResolvedValueOnce({ status: 200, json: async () => ({ success: true, data: { id: "u1" } }) });
    vi.stubGlobal("fetch", fetchMock);

    await expect(api.apiGet("/api/users/me")).resolves.toEqual({ id: "u1" });

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/users/me",
      "/api/auth/refresh",
      "/api/users/me",
    ]);
    expect(new Headers(calledInit(fetchMock, 2).headers).get("Authorization")).toBe("Bearer fresh");
  });
});

describe("기존 모드는 그대로", () => {
  it("base URL이 비어 있으면 MSW 목 API 모드다", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "");
    vi.resetModules();
    const api = await import("@/lib/api");

    expect(api.usesMockApi).toBe(true);
    expect(api.resolveApiUrl("/api/projects")).toBe("/api/projects");
  });

  it("로컬 백엔드 직접 연결(http://localhost:4000)은 /api를 떼고 백엔드 주소로 보낸다", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "http://localhost:4000");
    vi.resetModules();
    const api = await import("@/lib/api");
    const { authApi } = await import("@/lib/services/auth");

    expect(api.usesMockApi).toBe(false);
    expect(authApi.githubLoginUrl()).toBe("http://localhost:4000/auth/github");
    expect(api.resolveApiUrl("/api/auth/refresh")).toBe("http://localhost:4000/auth/refresh");
  });
});
