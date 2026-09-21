import { ApiError } from "@/lib/api";

/**
 * 팀원 A(인증)와 팀원 B(GitHub·AI)가 정의한 에러 코드를 화면 문구로 옮긴다.
 * 3주차 검토 기준이며, 코드 목록 자체는 아직 A·B·C 협의 중이다
 * (백엔드에 일부만 구현되어 있음 — docs/api-requirements-frontend.md 참고).
 *
 * 여기 없는 코드는 서버가 내려준 message를 그대로 쓴다. 화면 동작까지 달라져야 하는
 * 코드(재발급·재시도 차단 등)는 호출부에서 err.is(...)로 직접 분기한다.
 */
export const API_ERROR_MESSAGES: Record<string, string> = {
  // 인증 (팀원 A)
  TOKEN_EXPIRED: "로그인이 만료되어 다시 시도하고 있어요",
  TOKEN_INVALID: "로그인이 필요해요",
  // GitHub 연동 (팀원 B)
  GITHUB_TOKEN_INVALID: "GitHub 연동이 만료되었어요. 다시 연결해주세요",
  GITHUB_RATE_LIMITED: "GitHub 요청 한도를 초과했어요. 잠시 후 다시 시도해주세요",
  REPO_NOT_LINKED: "연결된 Repository가 없어요. 먼저 Repository를 연결해주세요",
  REPO_ALREADY_LINKED: "이미 다른 Repository가 연결되어 있어요",
  GITHUB_ITEM_NOT_FOUND: "GitHub에서 해당 Issue/PR을 찾지 못했어요",
  LINK_ALREADY_EXISTS: "이미 매핑된 항목이에요",
  // AI 분해 (팀원 B)
  DESCRIPTION_TOO_SHORT: "기능 설명을 조금 더 자세히 적어주세요",
  AI_QUOTA_EXCEEDED: "AI 호출 한도를 초과했어요",
  AI_RESPONSE_PARSE_FAILED: "AI 응답을 해석하지 못했어요. 다시 시도해주세요",
  // 공통
  PROJECT_NOT_FOUND: "프로젝트를 찾을 수 없어요",
  TASK_NOT_FOUND: "Task를 찾을 수 없어요",
  VALIDATION_ERROR: "입력값을 확인해주세요",
};

/**
 * 예외를 사용자에게 보여줄 한 줄로 바꾼다.
 * 코드에 대응하는 문구가 있으면 그걸 쓰고, 없으면 서버 message, 그것도 없으면 fallback.
 */
export function describeApiError(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return fallback;
  if (error.code && API_ERROR_MESSAGES[error.code]) {
    return API_ERROR_MESSAGES[error.code];
  }
  return error.message || fallback;
}

/** 재시도해도 같은 결과가 나오는 오류인지. 버튼을 다시 눌러도 되는지 판단할 때 쓴다. */
export function isRetryable(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  return !error.is(
    "AI_QUOTA_EXCEEDED",
    "GITHUB_RATE_LIMITED",
    "TOKEN_INVALID",
    "REPO_NOT_LINKED",
    "REPO_ALREADY_LINKED",
    "LINK_ALREADY_EXISTS"
  );
}
