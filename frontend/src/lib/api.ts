/**
 * MSW 핸들러가 감싸는 공통 응답 형식({ success, data, message })을 파싱하는 fetch 래퍼.
 * docs/api/api-requirements-frontend.md 4-1 참고. 실제 백엔드도 같은 형식을 따르기로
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

/**
 * 비어 있으면 MSW 목 API로, 값이 있으면 실제 백엔드(예: http://localhost:4000)로 요청한다.
 * 배포에서는 `/api`로 두어 같은 출처로 요청하고 Next rewrites가 백엔드로 전달한다(`api-proxy.ts`).
 * NEXT_PUBLIC_ 변수는 빌드 시점에 인라인되므로 반드시 process.env.XXX 형태로 직접 참조한다.
 */
const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "";

/** MSW 목 API로 동작하는지. 로그인 여부 판단처럼 모드마다 기준이 다른 곳에서 쓴다. */
export const usesMockApi = !API_BASE_URL;

/**
 * 서비스 계층은 목 API 기준 경로(`/api/projects/...`)를 쓴다. 실제 백엔드(NestJS)에는
 * `/api` 접두사가 없으므로 떼어 내고 base URL을 붙인다. 화면·서비스 코드는 모드를 몰라도 된다.
 */
export function resolveApiUrl(path: string, baseUrl = API_BASE_URL): string {
  if (!baseUrl) return path;
  return baseUrl.replace(/\/$/, "") + path.replace(/^\/api(?=\/)/, "");
}

/**
 * Access 토큰은 XSS로 읽히지 않도록 localStorage가 아닌 메모리에만 둔다(팀원 A 설계).
 * 새로고침하면 사라지지만, 첫 요청이 TOKEN_MISSING으로 실패하면 Refresh 쿠키로 다시 받아온다.
 */
let accessToken: string | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function hasAccessToken(): boolean {
  return accessToken !== null;
}

const REFRESH_PATH = "/api/auth/refresh";
let refreshing: Promise<string> | null = null;

/**
 * Refresh 쿠키로 Access 토큰을 재발급한다. 서버가 호출마다 Refresh 토큰을 회전시키므로,
 * 만료된 요청 여러 개가 각자 재발급을 부르면 두 번째부터는 이미 폐기된 토큰을 보내
 * REFRESH_TOKEN_INVALID로 로그아웃된다. 진행 중인 재발급이 있으면 그 Promise를 공유한다.
 */
export function refreshAccessToken(): Promise<string> {
  if (!refreshing) {
    refreshing = request<{ accessToken: string }>(REFRESH_PATH, {
      method: "POST",
      // Refresh 쿠키는 백엔드 도메인의 /auth 경로에만 있으므로 교차 출처에서도 실어 보낸다.
      credentials: "include",
    })
      .then(({ accessToken: token }) => {
        accessToken = token;
        return token;
      })
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

async function parseBody<T>(res: Response): Promise<ApiResponse<T> | null> {
  try {
    return (await res.json()) as ApiResponse<T>;
  } catch {
    // 502 HTML 응답처럼 JSON이 아닌 경우. 호출부가 SyntaxError를 받지 않도록 한다.
    return null;
  }
}

async function request<T>(input: string, init?: RequestInit): Promise<T> {
  // 개발 환경에서는 MSW 워커가 준비되기 전에 fetch가 나가면 Next.js 서버까지
  // 그대로 도달해 404가 난다(서버엔 이 /api 경로들이 없으므로). instrumentation-client.ts가
  // 워커 시작을 fire-and-forget으로 트리거하므로, 실제 요청 전에 항상 그 Promise를 기다려
  // 레이스 컨디션을 없앤다. 프로덕션 빌드에는 이 모듈 자체가 없으므로 동적 import로만 접근한다.
  // 실제 백엔드를 쓰는 경우(NEXT_PUBLIC_API_BASE_URL 설정)에는 워커를 띄우지 않는다.
  if (process.env.NODE_ENV === "development" && !API_BASE_URL) {
    const { ensureWorkerStarted } = await import("@/mocks/browser");
    await ensureWorkerStarted();
  }

  const headers = new Headers(init?.headers);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);

  const res = await fetch(resolveApiUrl(input), { ...init, headers });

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

/**
 * 공통 요청 함수. 토큰이 만료(TOKEN_EXPIRED)됐거나 새로고침으로 메모리에서 사라진
 * (TOKEN_MISSING) 경우 한 번만 재발급 후 같은 요청을 다시 보낸다. 재발급마저 실패하면
 * 그 오류(REFRESH_TOKEN_INVALID 등)를 그대로 던져 화면이 로그인 필요 상태를 알 수 있게 한다.
 */
export async function apiFetch<T>(
  input: string,
  init?: RequestInit
): Promise<T> {
  try {
    return await request<T>(input, init);
  } catch (error) {
    const canRefresh =
      error instanceof ApiError &&
      error.is("TOKEN_EXPIRED", "TOKEN_MISSING") &&
      input !== REFRESH_PATH;
    if (!canRefresh) throw error;

    await refreshAccessToken();
    return request<T>(input, init);
  }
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

export function apiPut<T>(url: string, payload?: unknown) {
  return apiFetch<T>(url, {
    method: "PUT",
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
