import { ApiError } from "@/lib/api";

/**
 * 백엔드 ErrorCode(src/common/constants/error-code.ts)를 화면 문구로 옮긴다.
 * 4주차에 백엔드 구현 기준으로 코드 목록을 확정했고, 6주차에 팀원 A가 확정한 31개,
 * 8주차에 팀원 B가 매핑 API와 함께 추가한 3개까지 34개(docs/api/error-codes.md)에 맞췄다.
 * 11회차에 설정 화면용 Discord 코드 2개와 레포 분해용 2개를 팀원 D가, 동기화용 SYNC_IN_PROGRESS를
 * 팀원 C가 더해 백엔드 39개와 같다.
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
  // Discord 일일 요약 (팀원 A 11회차, 설정 화면용으로 팀원 D가 추가)
  DISCORD_WEBHOOK_NOT_CONFIGURED: "Discord 웹훅 주소를 먼저 저장해 주세요",
  DISCORD_WEBHOOK_FAILED:
    "Discord로 보내지 못했어요. 웹훅 주소가 지워졌거나 바뀌었는지 확인해 주세요",
  INVALID_MEMBER_ROLE: "멤버 역할은 관리자 또는 멤버만 지정할 수 있어요",
  // Task (팀원 A 5주차 docs/api/api-tasks.md). AI 생성과 직접 추가·이동 모두 같은 깊이 제한을 쓴다.
  TASK_NOT_FOUND: "Task를 찾을 수 없어요",
  TASK_TREE_TOO_DEEP: "Task는 최대 5단계까지만 만들 수 있어요",
  TASK_PARENT_INVALID: "그 위치로는 Task를 옮길 수 없어요",
  // 저장소 기반 Task Tree 초안 저장 (팀원 B 10주차, 확인 화면용으로 팀원 D가 추가)
  TASK_TREE_NOT_EMPTY: "이미 Task가 있는 프로젝트예요",
  REPOSITORY_MISMATCH: "연결 저장소가 바뀌었어요. 초안을 다시 만들어 주세요",
  TASK_ASSIGNEE_NOT_MEMBER: "프로젝트 멤버만 담당자로 지정할 수 있어요",
  TASK_INVALID_STATUS_TRANSITION: "완료된 Task는 미시작으로 되돌릴 수 없어요. 진행 중으로 다시 열어주세요",
  TASK_CHILDREN_NOT_DONE: "하위 Task가 모두 완료되어야 완료로 바꿀 수 있어요",
  // AI Task 생성 (팀원 B)
  AI_RATE_LIMIT_EXCEEDED: "AI 호출 한도를 초과했어요. 1분 정도 뒤에 다시 시도해주세요",
  // GitHub 연동 (팀원 B 6주차 구현). 원인별 코드는 저장소 연결에서만 오고,
  // 목록·Issue·PR 조회 실패는 모두 GITHUB_API_ERROR다(docs/api/api-github.md).
  GITHUB_API_ERROR: "GitHub 요청에 실패했어요. 잠시 후 다시 시도해주세요",
  GITHUB_TOKEN_INVALID: "GitHub 연동이 만료되었어요. 다시 로그인해주세요",
  GITHUB_OAUTH_APP_RESTRICTED:
    "Organization이 이 앱의 접근을 제한하고 있어요. Organization 관리자에게 앱 승인을 요청해주세요",
  GITHUB_SSO_REQUIRED: "Organization SSO 인증이 필요해요. GitHub에서 인증한 뒤 다시 시도해주세요",
  GITHUB_REPOSITORY_NOT_ACCESSIBLE: "저장소를 찾을 수 없거나 읽기 권한이 없어요. 이름과 권한을 확인해주세요",
  // Task-Issue/PR 매핑 (팀원 B 8주차 구현)
  GITHUB_ITEM_NOT_FOUND: "GitHub에서 해당 Issue/PR을 찾지 못했어요. 목록을 새로고침해주세요",
  LINK_ALREADY_EXISTS: "이미 다른 Task에 매핑된 항목이에요. 기존 매핑을 해제한 뒤 다시 시도해주세요",
  LINK_NOT_FOUND: "이미 해제된 매핑이에요. 목록을 새로고침해주세요",
  // 동기화 (팀원 A 9회차). 동기화 버튼은 실패로 띄우지 않고 진행 중으로 기다린다(github-sync-button.tsx).
  SYNC_IN_PROGRESS: "다른 팀원이 동기화하는 중이에요. 끝나면 결과를 다시 불러올게요",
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
    "TOKEN_INVALID",
    "REFRESH_TOKEN_INVALID",
    "PROJECT_ACCESS_DENIED",
    "PROJECT_OWNER_REQUIRED",
    // 저장소 권한·Organization 정책은 사용자가 GitHub에서 바꿔야 풀린다.
    "GITHUB_TOKEN_INVALID",
    "GITHUB_OAUTH_APP_RESTRICTED",
    "GITHUB_SSO_REQUIRED",
    "GITHUB_REPOSITORY_NOT_ACCESSIBLE",
    "LINK_ALREADY_EXISTS"
  );
}
