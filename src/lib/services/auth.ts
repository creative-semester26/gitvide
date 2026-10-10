import { apiPost, refreshAccessToken, resolveApiUrl } from "@/lib/api";

/**
 * 로그인 호출을 모아 둔다. 실제 GitHub OAuth 흐름은 팀원 A 구현 기준이다.
 *   1. 로그인 버튼 → githubLoginUrl()로 브라우저 이동(백엔드가 GitHub 인가 페이지로 보낸다)
 *   2. 백엔드 콜백이 Refresh 쿠키를 심고 프론트 /auth/callback으로 돌려보낸다
 *   3. /auth/callback이 refresh()로 Access 토큰을 받아 메모리에 두고 /projects로 이동한다
 * 목 API 모드에서는 login()/logout()이 항상 성공해 다음 화면 흐름을 확인할 수 있다.
 */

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

  /** 서버 세션/토큰 무효화 자리. 실제 구현 전까지는 항상 성공하는 목업이다. */
  logout() {
    return apiPost<null>("/api/auth/logout");
  },
};
