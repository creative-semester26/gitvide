import {
  apiFetch,
  apiGet,
  apiPost,
  hasAccessToken,
  refreshAccessToken,
  resolveApiUrl,
  setAccessToken,
  usesMockApi,
} from "@/lib/api";
import { session } from "@/lib/session";

/**
 * 로그인·로그아웃 호출을 모아 둔다. 실제 GitHub OAuth 흐름은 팀원 A 구현 기준이다.
 *   1. 로그인 버튼 → githubLoginUrl()로 브라우저 이동(백엔드가 GitHub 인가 페이지로 보낸다)
 *   2. 백엔드 콜백이 Refresh 쿠키를 심고 프론트 /auth/callback으로 돌려보낸다
 *   3. /auth/callback이 refresh()로 Access 토큰을 받아 메모리에 두고, me()로 사용자 정보를
 *      받아 세션에 저장한 뒤 /projects로 이동한다(세션은 화면의 사용자 이름 표시에 쓴다)
 * 목 API 모드에서는 login()/logout()이 항상 성공해 다음 화면 흐름을 확인할 수 있다.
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

  /** 실제 GitHub 로그인 시작. 백엔드가 GitHub 인가 페이지로 보낸다. */
  redirectToGithubLogin() {
    window.location.assign(this.githubLoginUrl());
  },

  /** POST /auth/refresh. 성공하면 이후 요청에 Authorization 헤더가 붙는다. */
  refresh() {
    return refreshAccessToken();
  },

  me() {
    return apiGet<UserProfile>("/api/users/me");
  },

  /**
   * 보호된 화면에 들어올 때 로그인 상태인지 확인한다.
   * - 목 API 모드: 목업 로그인이 저장한 세션 정보가 있는지 본다.
   * - 실제 API 모드: 메모리에 Access 토큰이 있는지 보고, 없으면(새로고침 등) Refresh 쿠키로
   *   재발급을 시도한다. 재발급이 실패하면 로그인되지 않은 것으로 본다.
   *
   * 새 탭이나 브라우저를 다시 연 경우에는 Refresh 쿠키로 로그인되지만 세션(sessionStorage)은
   * 비어 있어 사이드바에 이름 대신 "사용자"가 나온다(8주차 실서버 확인에서 발견). 이때는
   * /users/me로 채운다. 이름은 표시용이라 조회에 실패해도 로그인 상태는 그대로 둔다.
   */
  async ensureSignedIn(): Promise<boolean> {
    if (usesMockApi) return session.get() !== null;
    if (hasAccessToken()) return true;
    try {
      await refreshAccessToken();
    } catch {
      return false;
    }
    if (!session.get()) {
      try {
        const user = await this.me();
        session.set({ name: user.name, avatarUrl: user.profileUrl });
      } catch {
        // 표시용 정보라 무시한다.
      }
    }
    return true;
  },

  /**
   * 서버 로그아웃(토큰 무효화)을 요청하고, 결과와 상관없이 브라우저에 남은 로그인 정보
   * (세션 사용자 정보, 메모리의 Access 토큰)를 지운다. 서버 호출이 실패해도 화면은
   * 로그아웃된 상태여야 다시 로그인하게 할 수 있다.
   *
   * 서버는 Refresh 쿠키로 사용자를 찾아 세션을 끊으므로(팀원 A 6주차), 재발급과 같이 쿠키를
   * 실어 보내야 한다. 프론트와 백엔드는 출처가 달라 기본값으로는 쿠키가 빠지고, 서버는 그래도
   * 200을 주기 때문에 화면만 로그아웃되고 세션은 남는다(6주차 실서버 확인에서 발견).
   */
  async logout() {
    try {
      await apiFetch<null>("/api/auth/logout", { method: "POST", credentials: "include" });
    } finally {
      session.clear();
      setAccessToken(null);
    }
  },
};
