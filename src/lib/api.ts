/**
 * MSW 핸들러가 감싸는 공통 응답 형식({ success, data, message })을 파싱하는 fetch 래퍼.
 * docs/api-requirements-frontend.md 4-1 참고. 실제 백엔드도 같은 형식을 따르기로
 * 협의되었으므로, 나중에 MSW를 걷어내도 이 래퍼는 그대로 재사용한다.
 */

export type ApiResponse<T> =
  | { success: true; data: T; message?: string }
  | { success: false; data: null; message: string };

export class ApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ApiError";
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

  const body = (await res.json()) as ApiResponse<T>;

  if (!body.success) {
    throw new ApiError(body.message || "요청에 실패했어요");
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
