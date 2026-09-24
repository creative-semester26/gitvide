import { apiPost } from "@/lib/api";

/**
 * 로그인 호출을 모아 둔다. 실제 GitHub OAuth 흐름(리다이렉트·콜백·토큰 발급)은
 * 팀원 A 담당이며 아직 확정 전이다. 지금은 로그인 버튼을 누르면 다음 화면(/projects)으로
 * 넘어갈 수 있도록 항상 성공하는 목업만 제공한다.
 */

export type LoginResult = {
  user: { name: string; avatarUrl: string | null };
};

export const authApi = {
  login() {
    return apiPost<LoginResult>("/api/auth/login");
  },
};
