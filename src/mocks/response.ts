import { HttpResponse } from "msw";
import type { ApiResponse } from "@/lib/api";

/** docs/api-requirements-frontend.md 4-1의 공통 응답 형식으로 감싼다. */
export function ok<T>(data: T, message?: string) {
  return HttpResponse.json<ApiResponse<T>>({ success: true, data, message });
}

export function fail(message: string, status = 400) {
  return HttpResponse.json<ApiResponse<never>>(
    { success: false, data: null, message },
    { status }
  );
}
