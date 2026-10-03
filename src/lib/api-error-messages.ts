import { ApiError } from "@/lib/api";

/**
 * 백엔드 ErrorCode(src/common/constants/error-code.ts)를 화면 문구로 옮긴다.
 * 4주차에 백엔드 구현 기준으로 코드 목록을 확정했다(docs/api-requirements-frontend.md 8절).
 *
 * 여기 없는 코드는 서버가 내려준 message를 그대로 쓴다. VALIDATION_ERROR처럼 서버 문구가
 * 더 구체적인 코드("프로젝트 이름을 입력해 주세요")는 일부러 넣지 않았다.
 * 화면 동작까지 달라져야 하는 코드(재발급·재시도 차단 등)는 호출부에서 err.is(...)로 분기한다.
 */
export const API_ERROR_MESSAGES: Record<string, string> = {
  // 인증 (팀원 A). TOKEN_EXPIRED·TOKEN_MISSING은 apiFetch가 자동 재발급하므로
  // 화면에 올라오는 건 재발급까지 실패한 경우다.
  UNAUTHORIZED: "로그인이 필요해요",
  TOKEN_MISSING: "로그인이 필요해요",
  TOKEN_EXPIRED: "로그인이 만료되었어요. 다시 로그인해주세요",
  TOKEN_INVALID: "로그인 정보가 올바르지 않아요. 다시 로그인해주세요",
  REFRESH_TOKEN_INVALID: "로그인이 만료되었어요. 다시 로그인해주세요",
  OAUTH_STATE_MISMATCH: "로그인 요청이 만료되었어요. 다시 시도해주세요",
  OAUTH_EXCHANGE_FAILED: "GitHub 로그인이 취소되었거나 실패했어요",
  USER_NOT_FOUND: "해당 GitHub 아이디로 가입한 사용자가 없어요",
  // 프로젝트·멤버 (팀원 A)
  FORBIDDEN: "이 작업을 할 권한이 없어요",
  PROJECT_NOT_FOUND: "프로젝트를 찾을 수 없어요",
  PROJECT_ACCESS_DENIED: "이 프로젝트에 대한 권한이 없어요",
  PROJECT_OWNER_REQUIRED: "프로젝트 소유자만 할 수 있어요",
  PROJECT_OWNER_IMMUTABLE: "프로젝트 소유자의 역할은 바꾸거나 내보낼 수 없어요",
  PROJECT_MEMBER_NOT_FOUND: "프로젝트 멤버를 찾을 수 없어요",
  PROJECT_MEMBER_ALREADY_EXISTS: "이미 프로젝트에 참여 중인 사용자예요",
  INVALID_MEMBER_ROLE: "멤버 역할은 관리자 또는 멤버만 지정할 수 있어요",
  // Task (팀원 A 5주차 docs/api-tasks.md). AI 생성과 직접 추가·이동 모두 같은 깊이 제한을 쓴다.
  TASK_NOT_FOUND: "Task를 찾을 수 없어요",
  TASK_TREE_TOO_DEEP: "Task는 최대 5단계까지만 만들 수 있어요",
  TASK_PARENT_INVALID: "그 위치로는 Task를 옮길 수 없어요",
  TASK_ASSIGNEE_NOT_MEMBER: "프로젝트 멤버만 담당자로 지정할 수 있어요",
  TASK_INVALID_STATUS_TRANSITION: "완료된 Task는 미시작으로 되돌릴 수 없어요. 진행 중으로 다시 열어주세요",
  TASK_CHILDREN_NOT_DONE: "하위 Task가 모두 완료되어야 완료로 바꿀 수 있어요",
  // AI Task 생성 (팀원 B)
  AI_RATE_LIMIT_EXCEEDED: "AI 호출 한도를 초과했어요. 1분 정도 뒤에 다시 시도해주세요",
  // GitHub 연동 (팀원 B 3주차 명세 — 백엔드 구현 전이라 코드명이 바뀔 수 있음)
  GITHUB_API_ERROR: "GitHub 요청에 실패했어요. 잠시 후 다시 시도해주세요",
  GITHUB_TOKEN_INVALID: "GitHub 연동이 만료되었어요. 다시 연결해주세요",
  GITHUB_RATE_LIMITED: "GitHub 요청 한도를 초과했어요. 잠시 후 다시 시도해주세요",
  REPO_NOT_LINKED: "연결된 Repository가 없어요. 먼저 Repository를 연결해주세요",
  REPO_ALREADY_LINKED: "이미 다른 Repository가 연결되어 있어요",
  GITHUB_ITEM_NOT_FOUND: "GitHub에서 해당 Issue/PR을 찾지 못했어요",
  LINK_ALREADY_EXISTS: "이미 매핑된 항목이에요",
  // 공통
  INTERNAL_SERVER_ERROR: "서버에서 오류가 발생했어요. 잠시 후 다시 시도해주세요",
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
    "AI_RATE_LIMIT_EXCEEDED",
    "GITHUB_RATE_LIMITED",
    "TOKEN_INVALID",
    "REFRESH_TOKEN_INVALID",
    "PROJECT_ACCESS_DENIED",
    "PROJECT_OWNER_REQUIRED",
    "REPO_NOT_LINKED",
    "REPO_ALREADY_LINKED",
    "LINK_ALREADY_EXISTS"
  );
}
