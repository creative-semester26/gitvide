import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  apiGet,
  apiPost,
  refreshAccessToken,
  resolveApiUrl,
  setAccessToken,
  withQuery,
} from "@/lib/api";
import {
  API_ERROR_MESSAGES,
  describeApiError,
  isRetryable,
} from "@/lib/api-error-messages";

/** 예외를 ApiError로 좁혀서 돌려준다. 성공하면 테스트를 실패시킨다. */
async function catchApiError(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error("ApiError가 발생하지 않았습니다");
}

function respond(body: unknown, status = 200) {
  return vi.fn().mockResolvedValue({
    status,
    json: async () => body,
  } as unknown as Response);
}

afterEach(() => {
  vi.unstubAllGlobals();
  setAccessToken(null);
});

describe("apiFetch", () => {
  it("성공 응답에서 data만 꺼내 준다", async () => {
    vi.stubGlobal("fetch", respond({ success: true, data: { id: "1" } }));
    await expect(apiGet<{ id: string }>("/api/projects/1")).resolves.toEqual({
      id: "1",
    });
  });

  it("실패 응답의 errorCode를 ApiError에 담아 던진다", async () => {
    vi.stubGlobal(
      "fetch",
      respond(
        { success: false, errorCode: "TOKEN_EXPIRED", message: "만료됨" },
        401
      )
    );

    const error = await catchApiError(apiGet("/api/users/me"));
    expect(error).toBeInstanceOf(ApiError);
    expect(error.code).toBe("TOKEN_EXPIRED");
    expect(error.status).toBe(401);
    expect(error.message).toBe("만료됨");
  });

  it("is()로 화면이 코드를 구분할 수 있다", async () => {
    vi.stubGlobal(
      "fetch",
      respond({ success: false, errorCode: "GITHUB_REPOSITORY_NOT_ACCESSIBLE", message: "" }, 404)
    );

    const error = await catchApiError(apiGet("/api/x"));
    expect(error.is("GITHUB_REPOSITORY_NOT_ACCESSIBLE")).toBe(true);
    expect(error.is("TOKEN_EXPIRED", "TOKEN_INVALID")).toBe(false);
  });

  it("errorCode 없이 실패해도 message로 예외를 만든다", async () => {
    vi.stubGlobal(
      "fetch",
      respond({ success: false, message: "알 수 없는 오류" }, 500)
    );

    const error = await catchApiError(apiPost("/api/x"));
    expect(error.code).toBeUndefined();
    expect(error.message).toBe("알 수 없는 오류");
  });

  it("JSON이 아닌 응답에서도 SyntaxError 대신 ApiError를 던진다", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        status: 502,
        json: async () => {
          throw new SyntaxError("Unexpected token <");
        },
      } as unknown as Response)
    );

    const error = await catchApiError(apiGet("/api/x"));
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(502);
  });
});

describe("withQuery", () => {
  it("값이 있는 파라미터만 붙인다", () => {
    expect(
      withQuery("/api/repos", { page: 2, per_page: undefined, state: "" })
    ).toBe("/api/repos?page=2");
  });

  it("파라미터가 없으면 경로를 그대로 둔다", () => {
    expect(withQuery("/api/repos", { page: undefined })).toBe("/api/repos");
  });
});

describe("에러 문구 변환", () => {
  it("코드에 맞는 안내 문구로 바꾼다", () => {
    const error = new ApiError("Rate limit exceeded", {
      code: "AI_RATE_LIMIT_EXCEEDED",
      status: 429,
    });
    expect(describeApiError(error, "실패")).toContain("한도");
  });

  it("모르는 코드면 서버 message를 그대로 쓴다", () => {
    const error = new ApiError("서버 메시지", { code: "NEW_CODE", status: 400 });
    expect(describeApiError(error, "실패")).toBe("서버 메시지");
  });

  it("ApiError가 아니면 fallback을 쓴다", () => {
    expect(describeApiError(new Error("네트워크"), "실패")).toBe("실패");
  });

  it("재시도해도 소용없는 오류를 구분한다", () => {
    expect(
      isRetryable(new ApiError("", { code: "AI_RATE_LIMIT_EXCEEDED", status: 429 }))
    ).toBe(false);
    expect(
      isRetryable(new ApiError("", { code: "TASK_TREE_TOO_DEEP", status: 400 }))
    ).toBe(true);
  });
});

describe("실제 백엔드 경로 변환", () => {
  it("base URL이 없으면 목 API 경로를 그대로 쓴다", () => {
    expect(resolveApiUrl("/api/projects/1", "")).toBe("/api/projects/1");
  });

  it("base URL이 있으면 /api 접두사를 떼고 붙인다", () => {
    expect(resolveApiUrl("/api/projects/1/task-generations", "http://localhost:4000/")).toBe(
      "http://localhost:4000/projects/1/task-generations"
    );
  });

  it("경로 중간의 api는 건드리지 않는다", () => {
    expect(resolveApiUrl("/api/apis", "http://b")).toBe("http://b/apis");
  });
});

/**
 * 경로별로 응답을 정해 두는 fetch 목. 호출 기록(경로·헤더·credentials)을 함께 남긴다.
 * 같은 경로의 응답은 호출될 때마다 앞에서부터 하나씩 꺼낸다.
 */
function routeFetch(routes: Record<string, Array<{ body: unknown; status?: number }>>) {
  const calls: Array<{ url: string; auth: string | null; credentials?: RequestCredentials }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      calls.push({ url, auth: headers.get("Authorization"), credentials: init?.credentials });
      const next = routes[url]?.shift();
      if (!next) throw new Error(`예상하지 못한 요청: ${url}`);
      return { status: next.status ?? 200, json: async () => next.body } as unknown as Response;
    })
  );
  return calls;
}

const expired = () => ({
  body: { success: false, errorCode: "TOKEN_EXPIRED", message: "만료" },
  status: 401,
});
const refreshed = () => ({ body: { success: true, data: { accessToken: "new-token" } } });

describe("Access 토큰 재발급", () => {
  it("Access 토큰이 있으면 Authorization 헤더에 싣는다", async () => {
    setAccessToken("abc");
    const calls = routeFetch({ "/api/projects": [{ body: { success: true, data: [] } }] });
    await apiGet("/api/projects");
    expect(calls[0].auth).toBe("Bearer abc");
  });

  it("TOKEN_EXPIRED면 재발급 후 같은 요청을 새 토큰으로 다시 보낸다", async () => {
    setAccessToken("old-token");
    const calls = routeFetch({
      "/api/projects": [expired(), { body: { success: true, data: ["ok"] } }],
      "/api/auth/refresh": [refreshed()],
    });

    await expect(apiGet("/api/projects")).resolves.toEqual(["ok"]);
    expect(calls.map((c) => c.url)).toEqual([
      "/api/projects",
      "/api/auth/refresh",
      "/api/projects",
    ]);
    expect(calls[1].credentials).toBe("include");
    expect(calls[2].auth).toBe("Bearer new-token");
  });

  it("새로고침으로 토큰이 없을 때(TOKEN_MISSING)도 쿠키로 재발급을 시도한다", async () => {
    const calls = routeFetch({
      "/api/projects": [
        { body: { success: false, errorCode: "TOKEN_MISSING", message: "" }, status: 401 },
        { body: { success: true, data: [] } },
      ],
      "/api/auth/refresh": [refreshed()],
    });
    await apiGet("/api/projects");
    expect(calls).toHaveLength(3);
  });

  it("동시에 만료된 요청이 여러 개여도 재발급은 한 번만 나간다", async () => {
    const calls = routeFetch({
      "/api/projects": [expired(), { body: { success: true, data: 1 } }],
      "/api/projects/1/tasks": [expired(), { body: { success: true, data: 2 } }],
      "/api/auth/refresh": [refreshed()],
    });

    await expect(
      Promise.all([apiGet("/api/projects"), apiGet("/api/projects/1/tasks")])
    ).resolves.toEqual([1, 2]);
    expect(calls.filter((c) => c.url === "/api/auth/refresh")).toHaveLength(1);
  });

  it("개발 모드의 effect 중복 실행처럼 재발급을 연달아 불러도 요청은 한 번이다", async () => {
    const calls = routeFetch({ "/api/auth/refresh": [refreshed()] });
    await Promise.all([refreshAccessToken(), refreshAccessToken()]);
    expect(calls).toHaveLength(1);
  });

  it("재발급이 실패하면 그 오류를 던지고 다시 재발급하지 않는다", async () => {
    const calls = routeFetch({
      "/api/projects": [expired()],
      "/api/auth/refresh": [
        {
          body: { success: false, errorCode: "REFRESH_TOKEN_INVALID", message: "" },
          status: 401,
        },
      ],
    });

    const error = await catchApiError(apiGet("/api/projects"));
    expect(error.code).toBe("REFRESH_TOKEN_INVALID");
    expect(calls).toHaveLength(2);
  });

  it("권한 없음(403)처럼 토큰과 무관한 실패는 재발급하지 않는다", async () => {
    const calls = routeFetch({
      "/api/projects/1": [
        {
          body: { success: false, errorCode: "PROJECT_ACCESS_DENIED", message: "" },
          status: 403,
        },
      ],
    });
    const error = await catchApiError(apiGet("/api/projects/1"));
    expect(error.code).toBe("PROJECT_ACCESS_DENIED");
    expect(calls).toHaveLength(1);
  });
});

/**
 * 백엔드 ErrorCode enum(backend/src/common/constants/error-code.ts). 6주차 main 7b4f08a의 31개
 * (팀원 A의 공통 에러 코드 확정 PR #6, 팀원 B의 GitHub 연동 PR #5·#7)에 8주차 member-b e1d31b6의
 * 매핑 API 코드 3개를 더한 34개. 11회차에 팀원 D가 설정 화면용 Discord 코드 2개와
 * 레포 분해 확인 화면용 TASK_TREE_NOT_EMPTY·REPOSITORY_MISMATCH를 더했다
 * 같은 시기의 SYNC_IN_PROGRESS는 팀원 C가 동기화 버튼과 함께 더해 39개다.
 * 백엔드에 코드가 추가되면 이 목록도 함께 갱신한다(docs/api/error-codes.md와 같은 목록).
 */
const BACKEND_ERROR_CODES = [
  "VALIDATION_ERROR",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "USER_NOT_FOUND",
  "TOKEN_MISSING",
  "TOKEN_EXPIRED",
  "TOKEN_INVALID",
  "REFRESH_TOKEN_INVALID",
  "OAUTH_STATE_MISMATCH",
  "OAUTH_EXCHANGE_FAILED",
  "GITHUB_API_ERROR",
  "GITHUB_TOKEN_INVALID",
  "GITHUB_OAUTH_APP_RESTRICTED",
  "GITHUB_SSO_REQUIRED",
  "GITHUB_REPOSITORY_NOT_ACCESSIBLE",
  "GITHUB_ITEM_NOT_FOUND",
  "LINK_ALREADY_EXISTS",
  "LINK_NOT_FOUND",
  "PROJECT_NOT_FOUND",
  "PROJECT_ACCESS_DENIED",
  "PROJECT_OWNER_REQUIRED",
  "PROJECT_OWNER_IMMUTABLE",
  "PROJECT_MEMBER_NOT_FOUND",
  "PROJECT_MEMBER_ALREADY_EXISTS",
  "INVALID_MEMBER_ROLE",
  "TASK_NOT_FOUND",
  "TASK_TREE_TOO_DEEP",
  "TASK_PARENT_INVALID",
  "TASK_ASSIGNEE_NOT_MEMBER",
  "TASK_INVALID_STATUS_TRANSITION",
  "TASK_CHILDREN_NOT_DONE",
  "AI_RATE_LIMIT_EXCEEDED",
  "INTERNAL_SERVER_ERROR",
  "DISCORD_WEBHOOK_NOT_CONFIGURED",
  "DISCORD_WEBHOOK_FAILED",
  "TASK_TREE_NOT_EMPTY",
  "REPOSITORY_MISMATCH",
  "SYNC_IN_PROGRESS",
];

/** 서버 message가 상황별로 더 구체적이라 일부러 화면 문구를 두지 않는 코드. */
const SERVER_MESSAGE_CODES = ["VALIDATION_ERROR", "NOT_FOUND"];

describe("백엔드 에러코드 대응표", () => {
  it("백엔드의 모든 코드는 화면 문구가 있거나 서버 문구를 쓰도록 정해져 있다", () => {
    const undecided = BACKEND_ERROR_CODES.filter(
      (code) => !API_ERROR_MESSAGES[code] && !SERVER_MESSAGE_CODES.includes(code)
    );
    expect(undecided).toEqual([]);
  });

  it("대응표에 백엔드에 없는 코드가 남아 있지 않다", () => {
    // 3주차 명세에만 있던 코드(REPO_NOT_LINKED 등)가 남아 있으면 화면이 오지 않을 응답을 기다린다.
    const stale = Object.keys(API_ERROR_MESSAGES).filter(
      (code) => !BACKEND_ERROR_CODES.includes(code)
    );
    expect(stale).toEqual([]);
  });

  it("서버 문구를 쓰는 코드는 message를 그대로 보여준다", () => {
    const error = new ApiError("프로젝트 이름을 입력해 주세요.", {
      code: "VALIDATION_ERROR",
      status: 400,
    });
    expect(describeApiError(error, "실패")).toBe("프로젝트 이름을 입력해 주세요.");
  });
});
