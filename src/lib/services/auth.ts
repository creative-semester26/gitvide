import {
  apiGet,
  apiPost,
  refreshAccessToken,
  resolveApiUrl,
  setAccessToken,
} from "@/lib/api";

/**
 * 로그인·로그아웃 호출을 모아 둔다. 실제 GitHub OAuth 흐름은 팀원 A 구현 기준이다.
 *   1. 로그인 버튼 → githubLoginUrl()로 브라우저 이동(백엔드가 GitHub 인가 페이지로 보낸다)
 *   2. 백엔드 콜백이 Refresh 쿠키를 심고 프론트 /auth/callback으로 돌려보낸다
 *   3. /auth/callback이 refresh()로 Access 토큰을 받아 메모리에 두고, me()로 사용자 정보를
 *      받아 세션에 저장한 뒤 /projects로 이동한다(세션이 있어야 로그인 가드를 통과한다)
 * 목 API 모드에서는 login()이 항상 성공해 다음 화면으로 넘어갈 수 있게 한다.
 */

/** GET /users/me 응답(팀원 A UserProfileDto). 토큰 값은 내려오지 않는다. */
export type UserProfile = {
  id: string;
  githubId: string;
  githubLogin: string | null;
  name: string;
  profileUrl: string | null;
  githubConnected: boolean;
  createdAt: string;
};

export type LoginResult = {
  user: { name: string; avatarUrl: string | null };
};

export const authApi = {
  login() {
    return apiPost<LoginResult>("/api/auth/login");
  },

  /** GET /auth/github. fetch가 아니라 페이지 이동으로 열어야 한다(리다이렉트 흐름). */
  githubLoginUrl() {
    return resolveApiUrl("/api/auth/github");
  },

  /** POST /auth/refresh. 성공하면 이후 요청에 Authorization 헤더가 붙는다. */
  refresh() {
    return refreshAccessToken();
  },

  me() {
    return apiGet<UserProfile>("/api/users/me");
  },

  /**
   * 서버 세션/토큰 무효화 자리(팀원 A 6주차 예정, 지금은 목업만 있다).
   * 서버 호출이 실패해도 메모리의 Access 토큰은 반드시 지운다 — 남아 있으면 다음 사용자의
   * 요청에 이전 사용자의 토큰이 붙는다.
   */
  async logout() {
    try {
      return await apiPost<null>("/api/auth/logout");
    } finally {
      setAccessToken(null);
    }
  },
};
