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
