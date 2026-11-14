import { HttpResponse } from "msw";
import type { ApiFailure, ApiResponse } from "@/lib/api";

/** docs/api/api-requirements-frontend.md 4-1의 공통 응답 형식으로 감싼다. */
export function ok<T>(data: T, message?: string, status = 200) {
  return HttpResponse.json<ApiResponse<T>>({ success: true, data, message }, { status });
}

/**
 * 실패 응답. 팀원 A가 정의한 형식({ success, errorCode, message })을 따른다.
 * errorCode를 빼면 화면이 만료·권한·Rate Limit을 구분할 수 없으므로 항상 함께 내려준다.
 */
export function fail(errorCode: string, message: string, status = 400) {
  return HttpResponse.json<ApiFailure>(
    { success: false, errorCode, message },
    { status }
  );
}
