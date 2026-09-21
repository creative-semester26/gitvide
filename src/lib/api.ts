/**
 * MSW 핸들러가 감싸는 공통 응답 형식({ success, data, message })을 파싱하는 fetch 래퍼.
 * docs/api-requirements-frontend.md 4-1 참고. 실제 백엔드도 같은 형식을 따르기로
 * 협의되었으므로, 나중에 MSW를 걷어내도 이 래퍼는 그대로 재사용한다.
 *
 * 실패 응답은 팀원 A가 정의한 { success: false, errorCode, message } 형식이다.
 * errorCode를 버리면 화면이 토큰 만료·권한·Rate Limit을 구분할 수 없으므로
 * ApiError가 코드를 그대로 들고 다닌다(3주차 검토에서 확인된 항목).
 */

export type ApiSuccess<T> = { success: true; data: T; message?: string };
export type ApiFailure = {
  success: false;
  /** 팀원 A·B가 정의한 에러 코드. 서버가 아직 내려주지 않는 경우도 있어 optional. */
  errorCode?: string;
  message: string;
};
export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;

export class ApiError extends Error {
  /** 서버가 내려준 errorCode. 코드 없이 실패한 경우(네트워크·비정상 응답)는 undefined. */
  readonly code?: string;
  readonly status: number;

  constructor(message: string, options: { code?: string; status: number }) {
    super(message);
    this.name = "ApiError";
    this.code = options.code;
    this.status = options.status;
  }

  /** `if (err.is("TOKEN_EXPIRED"))`처럼 화면에서 분기할 때 사용한다. */
  is(...codes: string[]): boolean {
    return this.code !== undefined && codes.includes(this.code);
  }
}

async function parseBody<T>(res: Response): Promise<ApiResponse<T> | null> {
  try {
    return (await res.json()) as ApiResponse<T>;
  } catch {
    // 502 HTML 응답처럼 JSON이 아닌 경우. 호출부가 SyntaxError를 받지 않도록 한다.
    return null;
  }
}

export async function apiFetch<T>(
  input: string,
  init?: RequestInit
): Promise<T> {
  // 개발 환경에서는 MSW 워커가 준비되기 전에 fetch가 나가면 Next.js 서버까지
  // 그대로 도달해 404가 난다(서버엔 이 /api 경로들이 없으므로). instrumentation-client.ts가
  // 워커 시작을 fire-and-forget으로 트리거하므로, 실제 요청 전에 항상 그 Promise를 기다려
  // 레이스 컨디션을 없앤다. 프로덕션 빌드에는 이 모듈 자체가 없으므로 동적 import로만 접근한다.
  if (process.env.NODE_ENV === "development") {
    const { ensureWorkerStarted } = await import("@/mocks/browser");
    await ensureWorkerStarted();
  }

  const res = await fetch(input, {
    headers: { "Content-Type": "application/json", ...init?.headers },
    ...init,
  });

  const body = await parseBody<T>(res);

  if (body === null) {
    throw new ApiError("서버 응답을 읽지 못했어요", { status: res.status });
  }

  if (!body.success) {
    throw new ApiError(body.message || "요청에 실패했어요", {
      code: body.errorCode,
      status: res.status,
    });
  }

  return body.data;
}

export function apiGet<T>(url: string) {
  return apiFetch<T>(url);
}

export function apiPost<T>(url: string, payload?: unknown) {
  return apiFetch<T>(url, {
    method: "POST",
    body: payload !== undefined ? JSON.stringify(payload) : undefined,
  });
}

export function apiPatch<T>(url: string, payload?: unknown) {
  return apiFetch<T>(url, {
    method: "PATCH",
    body: payload !== undefined ? JSON.stringify(payload) : undefined,
  });
}

export function apiDelete<T>(url: string) {
  return apiFetch<T>(url, { method: "DELETE" });
}

/** 쿼리스트링을 만든다. undefined/null 값은 제외해 기본값은 서버가 정하도록 둔다. */
export function withQuery(
  path: string,
  params: Record<string, string | number | undefined | null>
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    query.set(key, String(value));
  }
  const queryString = query.toString();
  return queryString ? `${path}?${queryString}` : path;
}
