import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiGet, apiPost, withQuery } from "@/lib/api";
import { describeApiError, isRetryable } from "@/lib/api-error-messages";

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
      respond({ success: false, errorCode: "REPO_NOT_LINKED", message: "" }, 400)
    );

    const error = await catchApiError(apiGet("/api/x"));
    expect(error.is("REPO_NOT_LINKED")).toBe(true);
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
      code: "GITHUB_RATE_LIMITED",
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
      isRetryable(new ApiError("", { code: "AI_QUOTA_EXCEEDED", status: 403 }))
    ).toBe(false);
    expect(
      isRetryable(new ApiError("", { code: "AI_RESPONSE_PARSE_FAILED", status: 500 }))
    ).toBe(true);
  });
});
